// Airbus A380-800 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.A380. Civil page four-engine double-deck wide-body, same systems as the 747 / 777 / An-225
// (sim/systems/jet/JetSystems.js, spec-driven; >2 engines: each simulated engine drives the two engines of its side;
// engines[k].noReverse: the outboard engines have no thrust reversers, like the real A380).
//
// Real aircraft (A380-841, 4 x Rolls-Royce Trent 970B, ~310 kN / 70,000 lbf each): MTOW 575,000 kg, MLW 394,000 kg,
// OEW ~ 277,000 kg, fuel 320,000 L (~ 254 t), wing 845 m^2, span 79.75 m, AR 7.5, 1/4-chord sweep 33.5 deg, MAC
// ~ 14.6 m (FG JSBSim chord 47.9 ft), length 72.72 m, height 24.1 m. High lift: droop-nose devices (inboard) +
// slats (outboard), single-slotted Fowler flaps; CONF 0 / 1 (slats) / 1+F / 2 / 3 / FULL (flaps 0 / 8 / 17 / 26 /
// 33 deg). 8 spoilers per wing, 3 ailerons per wing, 4 elevators + THS, 2-piece rudder.
// Speeds: Vref ~ 140 kt at ~ 350 t (FULL); V1/VR/V2 ~ 145/150/160 kt at ~ 410 t CONF 2; VMO 340 kt, MMO 0.89,
// cruise M0.85 FL350-FL410, ceiling 43,000 ft; take-off field length at MTOW ~ 3,000 m (Trent 970).
//
// Geometry from the visual model (FlightGear A380-omega, GPL-2.0, assets/models/a380.glb, real size):
// FG frame x aft, y right, z up (m), nose tip x -22.68, tail x 50.0. Body (FDM) frame: nose -Z, right +X, up +Y,
// origin = CG (FG x 10.4, ~ 33 % MAC):   body = (fy, fz - CGZ, fx - CGX)
// Gear (tyre bottoms with the struts fully extended = the model pose): 2 wing gears (4 wheels) x 10.37, y +-5.53,
// z -9.44; 2 body gears (6 wheels) x 13.45, y +-2.66 (model z -8.91: A380Aircraft draws them 0.53 m lower so all
// 20 main wheels stand on the ground, as on the real aircraft) -> one combined contact per side at x 12.2, y +-3.8
// (the FDM has nose / left / right legs); nose (2 wheels) x -17.6, z -9.20 (wheelbase 29.8 m: real 31.9 m).
//
// Weight: MTOW 575 t needs ~ 3000 m; the archipelago's longest runways are 2500 m (Port Royal 06L/24R) and 3000 m
// (Gannet Island), so the reference load is a typical medium sector: OEW 277 t + 450 pax / bags 45 t + fuel 88 t
// = 410 t (like the An-225 flying at 420 t).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 10.4, CGZ = -1.8;
  const B = (x, y, z) => [+y.toFixed(3), +(z - CGZ).toFixed(3), +(x - CGX).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, f, part, dig) => [name, ...B(...f), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];

  FS.A380 = {
    name: 'Airbus A380-800',
    jet: true,
    airliner: true,
    heavy: true,
    airbus: true,
    mass: 410000,
    emptyMass: 277000, mtow: 575000, mlw: 394000, maxFuel: 254000, fuelRef: 88000, payload: 45000,
    inertia: [6.4e7, 1.0e8, 4.2e7], // pitch, yaw, roll (kg m^2)
    // Trent 970B under the wing: inboard pair FG y +-14.87, outboard +-25.43; each JetSystems engine (left / right)
    // drives the two engines of its side, ffScale = the side's fuel flow (2 x Trent 970, TSFC ~ 0.53 in cruise)
    engines: [
      { name: 'eng1', pos: B(12.1, -25.43, -4.58), maxThrust: 310000, ffScale: 23.5, noReverse: true },
      { name: 'eng2', pos: B(3.8, -14.87, -5.57), maxThrust: 310000, ffScale: 23.5 },
      { name: 'eng3', pos: B(3.8, 14.87, -5.57), maxThrust: 310000, ffScale: 23.5 },
      { name: 'eng4', pos: B(12.1, 25.43, -4.58), maxThrust: 310000, ffScale: 23.5, noReverse: true },
    ],
    maxRPM: 2700,
    // CONF 0 / 1 / 1+F / 2 / 3 / FULL as fractions of the 33 deg flap travel (CONF 1 = slats + droop nose only: a
    // small step for the FDM's single high-lift value, the model's slats follow the lever)
    flapNotches: [0, 0.04, 8 / 33, 17 / 33, 26 / 33, 1],
    flapNames: ['0', '1', '1+F', '2', '3', 'FULL'],
    flapMaxDeg: 33,
    flapTime: 45,
    flapEffect: { cl: 0.58, stall: -3.0, cm: 0.06, cd: 0.06, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.2 },
    gearTransit: 10,
    gearRetractRise: 2.2,
    gearCdA: 11, doorCdA: 2.0, gearDragPos: [0, -6.5, 0],
    stabTrim: 4.5,
    mach: { mcr: 0.87, tuck: 0.02, stall: 5 },
    downwashAR: 7.5,
    munk: [900, 820],
    ref: { area: 845, chord: 14.6, span: 79.75 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 7.5, span: 79.75, tail: 0.35 },
    steer: { deg: 70, v0: 3, v1: 30 },
    vSpeeds: { vs0: 108, vs: 138, vref: 140, vapp: 145, v1: 145, vr: 150, v2: 160, vmca: 120, vy: 300, vmo: 340, mmo: 0.89, vle: 250, vlo: 250, vfe: [263, 222, 182] },
    approachTune: { flareAgl: 20, locK: [0.03, 0.035], vs: { kp: 0.004, ki: 0.0015, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(50 + h * 24) }, // assistant's flare (sim/ui/autopilot.js)
    // approach assistant: CONF 2 on the localizer, 3 on the glideslope, FULL for landing
    approachFlaps: { loc: 17 / 33, gs: 26 / 33, final: 1 },
    approachIas: { direct: 220, loc: 185, gs: 160 },
    startTrim: { takeoff: -0.13, approach: 0.08, cruise: -0.03 },
    takeoffFlap: 17 / 33,
    restHeight: 7.45,
    // captain's eye = the FG A380-omega view 0 (x -19.53, 0.54 m left, z -1.60: the flight deck sits between the
    // two passenger decks, on the main-deck level)
    pilotEye: B(-19.53, -0.54, -1.6),
    modelFrame: { cgx: CGX, cgz: CGZ },
    minRunway: 2400,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha): side of body 3.6 m .. 20 m (droop nose, inboard flaps, spoilers 3-8),
      // outer 20 m .. tip 39.9 m (slats, outboard flaps, 3 ailerons, spoilers 1-2, wing-tip fence)
      { name: 'wingLI', part: 'leftWingInner', pos: B(6.8, -11.0, -3.7), side: -1, area: 262, chord: 12.5, AR: 7.5, cl0: 0.26, cm0: -0.07, cd0: 0.0058, stall: 15, incidence: 0.0, dihedral: 5.6, sweep: 33.5, flap: true, spoiler: true, aileron: 0.15 },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(16.6, -28.0, -2.0), side: -1, area: 160.5, chord: 6.0, AR: 7.5, cl0: 0.26, cm0: -0.07, cd0: 0.0058, stall: 15.5, incidence: -1.5, dihedral: 5.6, sweep: 33.5, flap: true, spoiler: true, aileron: 0.5 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(6.8, 11.0, -3.7), side: 1, area: 262, chord: 12.5, AR: 7.5, cl0: 0.26, cm0: -0.07, cd0: 0.0058, stall: 15, incidence: 0.0, dihedral: 5.6, sweep: 33.5, flap: true, spoiler: true, aileron: -0.15 },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(16.6, 28.0, -2.0), side: 1, area: 160.5, chord: 6.0, AR: 7.5, cl0: 0.26, cm0: -0.07, cd0: 0.0058, stall: 15.5, incidence: -1.5, dihedral: 5.6, sweep: 33.5, flap: true, spoiler: true, aileron: -0.5 },
      { name: 'hstab', part: 'hstab', pos: B(42.0, 0, -0.6), side: 0, area: 205.6, chord: 8.0, AR: 4.6, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -1.0, sweep: 35, elevator: 0.6, downwash: 0.7 },
      { name: 'vstab', part: 'vstab', pos: B(41.5, 0, 7.0), side: 0, vertical: true, area: 122.3, chord: 10.0, AR: 1.8, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 40, rudder: 0.55 },
    ],
    fuselageCdA: [95, 110, 7.2], // side, vertical, frontal (incl. the four 3 m Trent nacelles)
    fuselagePos: [0, 0.4, -2],
    gear: [
      { name: 'nose', pos: B(-17.6, 0, -9.2), k: 2.8e6, c: 1.3e5, steer: true, radius: 0.64, wheelI: 15,
        oleo: { tireK: 2.8e6, preload: 140000, stroke: 0.5, gamma: 1.3, cc: [48000, 95000], cr: [130000, 75000], kBottom: 2.2e7 },
        limit: [1.7e6, 2.6e6], rise: 0.25, fStatic: 240000, stub: B(-17.6, 0, -6.2) },
      { name: 'left', pos: B(12.2, -3.8, -9.44), k: 4.6e7, c: 1.35e6, brake: true, radius: 0.68, wheelI: 520, brakeTorque: 8.2e5,
        oleo: { tireK: 4.6e7, preload: 1.1e6, stroke: 0.55, gamma: 1.3, cc: [410000, 820000], cr: [1150000, 650000], kBottom: 3.8e8 },
        limit: [1.25e7, 1.8e7], rise: 0.3, fStatic: 1.9e6, stub: B(12.2, -3.4, -6.5) },
      { name: 'right', pos: B(12.2, 3.8, -9.44), k: 4.6e7, c: 1.35e6, brake: true, radius: 0.68, wheelI: 520, brakeTorque: 8.2e5,
        oleo: { tireK: 4.6e7, preload: 1.1e6, stroke: 0.55, gamma: 1.3, cc: [410000, 820000], cr: [1150000, 650000], kBottom: 3.8e8 },
        limit: [1.25e7, 1.8e7], rise: 0.3, fStatic: 1.9e6, stub: B(12.2, 3.4, -6.5) },
    ],
    tireFnMax: 3.3e7,
    fuselageCap: [7.5e7, 3.8e9],
    fireImpact: 4.4e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 26000, pivot: B(3, -3.6, -5), centroid: B(7, -11, -3.7), bounds: box(B(-2, -3.6, -6.6), B(17.5, -20, -2.2)), cap: 8.5e6, fcap: 1.4e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 14000, pivot: B(12, -20, -3), centroid: B(18, -28, -2), bounds: box(B(9, -20, -3.5), B(29.8, -39.9, 0.1)), cap: 3.5e6, fcap: 7e7 },
      rightWingInner: { mass: 26000, pivot: B(3, 3.6, -5), centroid: B(7, 11, -3.7), bounds: box(B(-2, 3.6, -6.6), B(17.5, 20, -2.2)), cap: 8.5e6, fcap: 1.4e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 14000, pivot: B(12, 20, -3), centroid: B(18, 28, -2), bounds: box(B(9, 20, -3.5), B(29.8, 39.9, 0.1)), cap: 3.5e6, fcap: 7e7 },
      hstab: { mass: 7000, pivot: B(37, 0, -0.8), centroid: B(42, 0, -0.6), bounds: box(B(35.3, -15.2, -1.9), B(49.8, 15.2, 0.5)), cap: 1.4e6, fcap: 2e7 },
      vstab: { mass: 6000, pivot: B(33, 0, 1.5), centroid: B(41, 0, 7), bounds: box(B(29.8, -0.7, 0.8), B(50, 0.7, 15.4)), cap: 1.4e6, fcap: 2e7 },
    },
    hull: [
      hp('noseTip', [-22.6, 0, -3.8], 'fuselage', 0.6), hp('noseChin', [-21.6, 0, -5.4], 'fuselage', 0.6),
      hp('bellyF', [-16, 0, -6.3], 'fuselage', 0.15), hp('bellyF2', [-8, 0, -6.45], 'fuselage', 0.1),
      hp('bellyM', [4, 0, -7.15], 'fuselage', 0.1), hp('bellyM2', [16, 0, -7.05], 'fuselage', 0.1), hp('bellyA', [24, 0, -6.45], 'fuselage', 0.1),
      hp('tail1', [30, 0, -5.45], 'fuselage', 0.1), hp('tailSkid', [34, 0, -4.95], 'fuselage', 0.15), hp('tailcone', [40, 0, -3.35], 'fuselage', 0.2),
      hp('tailEnd', [47.7, 0, -1.3], 'fuselage', 0.2),
      hp('roofF', [-12, 0, 1.9], 'fuselage', 0.3), hp('roofM', [5, 0, 2.05], 'fuselage', 0.3), hp('roofA', [26, 0, 2.05], 'fuselage', 0.3),
      ['noseStub', ...B(-17.6, 0, -6.2), 'noseGear', 1.0],
      hp('finTip', [48.5, 0, 15.3], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-14, -3.4, -2], 'fuselage', 0.2), hp('sideAL', [22, -3.5, -2], 'fuselage', 0.2),
        hp('bellyFL', [-8, -2.6, -5.6], 'fuselage', 0.15), hp('bellyAL', [20, -2.6, -5.9], 'fuselage', 0.15),
        hp('nacelle2L', [-0.1, -14.87, -7.0], 'leftWingInner', 0.35), hp('nacelle2LA', [6.5, -14.87, -6.4], 'leftWingInner', 0.3),
        hp('nacelle1L', [8.2, -25.43, -6.0], 'leftWingOuter', 0.35), hp('nacelle1LA', [14.5, -25.43, -5.5], 'leftWingOuter', 0.3),
        hp('wingLRootLE', [-0.5, -5.0, -5.5], 'leftWingInner', 0.4), hp('wingLMidLE', [10.5, -20.0, -3.0], 'leftWingInner', 0.4),
        hp('wingLMidTE', [17.3, -20.0, -2.9], 'leftWingInner', 0.2),
        hp('wingLOutLE', [17.5, -32.0, -1.8], 'leftWingOuter', 0.4), hp('wingLOutTE', [23, -32.0, -1.8], 'leftWingOuter', 0.2),
        hp('wingTipL', [27.5, -39.9, -1.3], 'leftWingOuter', 0.4),
        hp('hstabL', [48.5, -15.0, 0.2], 'hstab', 0.3),
        ['leftStub', ...B(12.2, -3.4, -6.5), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(-17, 0, -3), 200, 3.6, 55, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(-6, 0, -2.2), 900, 3.6, 190, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(10, 0, -2.2), 950, 3.7, 200, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(25, 0, -2.2), 800, 3.5, 170, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(37, 0, -1.6), 260, 2.6, 75, 0.2, 0.005, 'fuselage'],
      ['hstab', ...B(42, 0, -0.6), 20, 0.3, 140, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(3.8, -14.87, -5.57), 34, 1.5, 17, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(7, -11, -3.7), 90, 0.7, 150, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(18, -28, -2), 45, 0.45, 110, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.A380.toBody = (f) => B(f[0], f[1], f[2]);
})();
