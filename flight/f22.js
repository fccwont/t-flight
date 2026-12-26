// Lockheed Martin F-22A Raptor flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.F22. Flown through the FLCS in sim/f22/fcs.js (g / roll-rate command, thrust vectoring),
// engines in sim/f22/engine.js (2x F119-PW-100 -> fm.jetThrust).
//
// Real aircraft: length 18.92 m, span 13.56 m, height 5.08 m, wing 78.04 m^2 (LE sweep 42 deg, AR 2.36),
// empty 19700 kg, internal fuel 8200 kg, MTOW 38000 kg. F119: ~116 kN dry, ~156 kN with afterburner each,
// 2-D nozzles vectoring +-20 deg in pitch. Supercruise ~M1.5-1.8, Vmax ~M2.25, +9 / -3 g.
//
// Geometry from the visual model (Sketchfab "F22 Raptor FREE" by NLM-Group, CC-BY-4.0; _shots/f22diag7.txt):
// model units, nose +Z, left wing +X, scale 6.855 (18.92 m). CG at model (0, 0.12, -0.32):
//   body = (-mx * s, (my - 0.12) * s, -(mz + 0.32) * s)
// Gear (clip t = 6.7 s, struts as modelled): nose tire bottom model (0, -0.116, 0.465), mains (+-0.223, -0.104, -0.447)
// -> 14 % of the weight on the nose. The flight-model tire points sit one static stroke (0.12 m) below the
// modelled tires, so at rest the visual tires touch the ground.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.F22 = {
    name: 'F-22A Raptor',
    jet: true,
    // reference mass: empty 19700 + pilot 100 + 2 AIM-9 + 6 AIM-120 (1110 kg) + gun ammo 100 + fuel 6000 kg
    mass: 27010,
    emptyMass: 19700, mtow: 38000, maxFuel: 8200, fuelRef: 6000,
    inertia: [330000, 400000, 95000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-0.69, 0.11, 5.7], maxThrust: 156000 },
      { name: 'right', pos: [0.69, 0.11, 5.7], maxThrust: 156000 },
    ],
    engineData: {
      count: 2, idle: 5000, mil: 116000, max: 156000,
      // F119: built for supercruise, so the dry thrust keeps rising with ram pressure much more than an F110's
      ramDry: [[0, 1], [0.5, 1.0], [0.9, 1.1], [1.2, 1.22], [1.6, 1.33], [2.3, 1.4]],
      ramAB: [[0, 1], [0.5, 1.05], [0.9, 1.18], [1.2, 1.32], [1.6, 1.58], [2.3, 1.95]],
      t2Limit: 350,
      apuName: 'APU', // (auxiliary power unit, also starts the engines)
    },
    tvc: { deg: 20, arm: 5.7 }, // pitch thrust vectoring
    fcs: { alphaMax: 35, onSpeed: 11, gMax: 9, gMin: -3, pMax: 240, lift: 3.7 },
    maxRPM: 2700,
    // flaperons droop with the gear (takeoff / landing), nothing to select
    flapNotches: [0, 1], flapMaxDeg: 25, flapTime: 1.6,
    flapEffect: { cl: 0.3, stall: 0, cm: 0.03, cd: 0.025 },
    // no dedicated speedbrake: the rudders splay and the flaperons / ailerons split (drag only, on the fins)
    speedbrake: { cd: 0.12, liftDump: 0, cm: 0, time: 1.0 },
    gearTransit: 6.25, gearRetractRise: 0.7,
    gearCdA: 0.75, doorCdA: 0.35, gearDragPos: [0, -1.2, 0],
    stabTrim: 0,
    mach: { mcr: 0.9, tuck: 0, stall: 3, wave: { mdd: 0.9, mPeak: 1.1, peak: 0.0185, sup: 0.6 } },
    downwashAR: 5.5,
    munk: [16, 18],
    ref: { area: 78.04, chord: 5.8, span: 13.56 },
    rateDamp: [-3.5, -0.12, -0.06],
    groundEffect: { h: 1.6, span: 13 },
    steer: { deg: 30, v0: 4, v1: 40, g: 0.3 },
    vSpeeds: { vs: 120, vref: 140, vr: 145, vlo: 250, vle: 250, vmo: 800, mmo: 2.25 },
    restHeight: 1.54,
    pilotEye: [0, 1.15, -6.75],
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaperons (flap + roll). Outer panels: ailerons.
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.7, -0.15, -1.15], side: -1, area: 24, chord: 7.0, AR: 2.36, cl0: 0.04, cm0: -0.01, cd0: 0.005, stall: 38, incidence: 0, dihedral: 0, sweep: 42, flap: true, aileron: 1.0 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-5.4, -0.12, 0.45], side: -1, area: 15, chord: 3.6, AR: 2.36, cl0: 0.04, cm0: -0.01, cd0: 0.005, stall: 36, incidence: 0, dihedral: 0, sweep: 42, aileron: 1.3 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.7, -0.15, -1.15], side: 1, area: 24, chord: 7.0, AR: 2.36, cl0: 0.04, cm0: -0.01, cd0: 0.005, stall: 38, incidence: 0, dihedral: 0, sweep: 42, flap: true, aileron: -1.0 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [5.4, -0.12, 0.45], side: 1, area: 15, chord: 3.6, AR: 2.36, cl0: 0.04, cm0: -0.01, cd0: 0.005, stall: 36, incidence: 0, dihedral: 0, sweep: 42, aileron: -1.3 },
      { name: 'hstabL', part: 'hstab', pos: [-2.9, 0.5, 6.4], side: 0, area: 7.0, chord: 3.0, AR: 2.0, cl0: 0, cm0: 0, cd0: 0.0055, stall: 28, incidence: 0, sweep: 42, elevator: 1.25, downwash: 0.45, aileron: 1.5 },
      { name: 'hstabR', part: 'hstab', pos: [2.9, 0.5, 6.4], side: 0, area: 7.0, chord: 3.0, AR: 2.0, cl0: 0, cm0: 0, cd0: 0.0055, stall: 28, incidence: 0, sweep: 42, elevator: 1.25, downwash: 0.45, aileron: -1.5 },
      // twin canted fins (28 deg) lumped into one vertical surface (projected area)
      { name: 'vstab', part: 'vstab', pos: [0, 1.9, 4.9], side: 0, vertical: true, area: 15, chord: 3.6, AR: 1.3, cl0: 0, cm0: 0, cd0: 0.0055, stall: 26, incidence: 0, sweep: 22, rudder: 0.9, spoiler: true },
    ],
    fuselageCdA: [9, 14, 0.52],
    fuselagePos: [0, 0, -1.0],
    gear: [
      // nose strut navalised for carrier traps (the wire pitches the nose down hard): long stroke, strong damping
      { name: 'nose', pos: [0, -1.74, -5.38], k: 300000, c: 30000, steer: true, radius: 0.26, wheelI: 0.8,
        oleo: { tireK: 2.6e6, preload: 19000, stroke: 0.3, gamma: 1.3, cc: [42000, 60000], cr: [80000, 45000], kBottom: 1.4e7 },
        limit: [2600000, 3600000], rise: 0.15, fStatic: 37000, stub: [0, -0.85, -5.4] },
      { name: 'left', pos: [-1.53, -1.656, 0.87], k: 900000, c: 66000, brake: true, radius: 0.32, wheelI: 5, brakeTorque: 22000,
        oleo: { tireK: 4.5e6, preload: 66000, stroke: 0.35, gamma: 1.3, cc: [31000, 57000], cr: [92000, 48000], kBottom: 2e7 },
        limit: [1150000, 1700000], rise: 0.2, fStatic: 114000, stub: [-1.45, -0.85, 0.87] },
      { name: 'right', pos: [1.53, -1.656, 0.87], k: 900000, c: 66000, brake: true, radius: 0.32, wheelI: 5, brakeTorque: 22000,
        oleo: { tireK: 4.5e6, preload: 66000, stroke: 0.35, gamma: 1.3, cc: [31000, 57000], cr: [92000, 48000], kBottom: 2e7 },
        limit: [1150000, 1700000], rise: 0.2, fStatic: 114000, stub: [1.45, -0.85, 0.87] },
    ],
    tireFnMax: 2.6e6,
    fuselageCap: [5e6, 2.5e8],
    fireImpact: 3.6e6,
    wingLoad: [9.4, -4.4, 13.5, -6.6], // half-wing lift / half reference weight; 9 g service limit, x1.5 ultimate
    parts: {
      leftWingInner: { mass: 900, pivot: [-1.0, -0.2, -1.0], centroid: [-2.6, -0.15, -1.0], bounds: [[-4.1, -0.4, -6.0], [-0.9, 0.1, 4.0]], cap: 200000, fcap: 4e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 500, pivot: [-4.1, -0.15, 1.0], centroid: [-5.4, -0.12, 1.5], bounds: [[-6.8, -0.35, -1.5], [-4.1, 0.1, 4.0]], cap: 100000, fcap: 2e6 },
      rightWingInner: { mass: 900, pivot: [1.0, -0.2, -1.0], centroid: [2.6, -0.15, -1.0], bounds: [[0.9, -0.4, -6.0], [4.1, 0.1, 4.0]], cap: 200000, fcap: 4e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 500, pivot: [4.1, -0.15, 1.0], centroid: [5.4, -0.12, 1.5], bounds: [[4.1, -0.35, -1.5], [6.8, 0.1, 4.0]], cap: 100000, fcap: 2e6 },
      hstab: { mass: 400, pivot: [0, 0.4, 5.5], centroid: [0, 0.5, 6.6], bounds: [[-4.6, 0.3, 4.6], [4.6, 0.7, 8.0]], cap: 70000, fcap: 1.2e6 },
      vstab: { mass: 350, pivot: [0, 1.0, 4.5], centroid: [0, 2.0, 5.2], bounds: [[-3.2, 0.8, 3.0], [3.2, 3.2, 7.0]], cap: 70000, fcap: 1.2e6 },
    },
    hull: [
      ['noseTip', 0, 0, -11.0, 'fuselage', 0.6], ['radome', 0, -0.55, -9.5, 'fuselage', 0.6],
      ['bellyF', 0, -0.85, -3.0, 'fuselage', 0.1], ['bellyM', 0, -0.85, 0.5, 'fuselage', 0.1], ['bellyA', 0, -0.75, 3.0, 'fuselage', 0.1],
      ['tailHook', 0, -0.72, 4.0, 'fuselage', 0.2],
      ['canopy', 0, 1.45, -6.5, 'fuselage', 0.3], ['spine', 0, 1.0, -2.0, 'fuselage', 0.3], ['spineA', 0, 0.8, 3.0, 'fuselage', 0.2],
      ['noseStub', 0, -0.85, -5.4, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -1.9, -0.75, -6.0, 'fuselage', 0.3], ['bellyL', -1.3, -0.8, -1.0, 'fuselage', 0.1],
        ['tailNozzleL', -0.7, -0.35, 5.6, 'fuselage', 0.2], ['tailBoomL', -1.6, -0.4, 6.5, 'fuselage', 0.2],
        ['wingLRoot', -1.6, -0.3, -4.5, 'leftWingInner', 0.3], ['wingLMid', -4.0, -0.2, 0.0, 'leftWingInner', 0.3],
        ['wingLTE', -3.5, -0.2, 3.8, 'leftWingInner', 0.2],
        ['tipL', -6.75, -0.15, 2.0, 'leftWingOuter', 0.5], ['tipLA', -6.6, -0.15, 3.4, 'leftWingOuter', 0.3],
        ['hstabL', -4.5, 0.5, 7.5, 'hstab', 0.3], ['finTipL', -3.0, 3.1, 6.0, 'vstab', 0.5],
        ['leftStub', -1.45, -0.85, 0.87, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.1, -8.5, 2.0, 0.6, 1.4, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.3, -6.5, 4.5, 0.8, 3.0, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, -0.1, -3.0, 16, 0.9, 7.0, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, -0.1, 1.5, 18, 0.9, 7.0, 0.1, 0.012, 'fuselage'],
      ['tail', 0, -0.05, 5.0, 6, 0.7, 4.0, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.6, -0.15, -0.5, 4.0, 0.2, 18, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -5.4, -0.12, 1.5, 1.4, 0.12, 10, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    // carrier ops (sim/f22/carrier.js): tail hook (pivot between the engines), nose-gear launch bar
    hook: { pivot: [0, -0.7, 3.4], length: 2.4, down: [0, -2.05, 5.55] },
    launchBar: [0, -1.45, -5.75],
  };
})();
