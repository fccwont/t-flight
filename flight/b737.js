// Boeing 737-800 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.B737. Game-level airliner, same systems as the Learjet (sim/systems/jet/JetSystems.js, spec-driven).
//
// Real aircraft (737-800 / CFM56-7B26): 2 x 117 kN, MTOW 79,000 kg, MLW 66,360 kg, OEW ~41,400 kg, fuel 20,800 kg,
// wing 124.6 m^2, span 34.3 m (35.8 with winglets), MAC 3.96 m, sweep 25 deg, length 39.5 m. Vref (flaps 30,
// 62 t) ~140 kt, V1/Vr ~140-150 kt, Vmo 340 KIAS / Mmo 0.82, flap detents 1-2-5-10-15-25-30-40, leading-edge
// slats (outboard) + Krueger flaps (inboard), 6 spoilers per wing (4 flight + 2 ground), cascade reversers.
//
// Geometry from the visual model (assets/models/b737.glb, Sketchfab "Boeing 737 MAX 8" by Dlourine, CC-BY-4.0):
// model space Y up, nose -X, left wing +Z, 1 unit = 0.1512 m. Body (FDM) frame: nose -Z, right +X, up +Y,
// origin = CG (20 % MAC, ~0.35 m below the fuselage centre line):
//   body = OFF + RotY(-90 deg) * S * model  ->  body = (-mz S, my S - 3.026, mx S + 0.486)
(function () {
  const FS = window.FS || (window.FS = {});
  const S = 39.52 / 261.4;
  const OFF = [0, -3.026, 0.486];
  const toBody = (m) => [-m[2] * S + OFF[0], m[1] * S + OFF[1], m[0] * S + OFF[2]];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.B737 = {
    name: 'Boeing 737-800',
    jet: true,
    airliner: true,
    // reference mass: OEW 41,400 + 150 pax / bags 12,600 + fuel 8,000 kg
    mass: 62000,
    emptyMass: 41400, mtow: 79000, mlw: 66360, maxFuel: 20800, fuelRef: 8000, payload: 12600,
    inertia: [3.3e6, 4.8e6, 1.6e6], // pitch, yaw, roll (kg m^2)
    // CFM56-7B26 under the wing: thrust line 1.4 m below the CG -> power up pitches the nose UP (classic 737)
    engines: [
      { name: 'left', pos: [-4.84, -1.42, -3.0], maxThrust: 117000, ffScale: 5.0 },
      { name: 'right', pos: [4.84, -1.42, -3.0], maxThrust: 117000, ffScale: 5.0 },
    ],
    maxRPM: 2700,
    // detents 0 1 2 5 10 15 25 30 40 (fraction of 40 deg)
    flapNotches: [0, 1 / 40, 2 / 40, 5 / 40, 10 / 40, 15 / 40, 25 / 40, 30 / 40, 1],
    flapNames: ['UP', '1', '2', '5', '10', '15', '25', '30', '40'],
    flapMaxDeg: 40,
    flapTime: 34,
    // trailing-edge flaps + slats: the slats raise the stall angle (negative stall loss)
    flapEffect: { cl: 1.25, stall: -3.0, cm: 0.56, cd: 0.075, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.0 },
    gearTransit: 8,
    gearRetractRise: 1.0,
    gearCdA: 2.4, doorCdA: 0.5, gearDragPos: [0, -2.4, -3],
    stabTrim: 4.5,
    mach: { mcr: 0.74, tuck: 0.02, stall: 5 },
    downwashAR: 9.4,
    munk: [160, 145],
    ref: { area: 124.6, chord: 3.96, span: 34.3 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 3.0, span: 30, tail: 0.35 },
    steer: { deg: 60, v0: 3, v1: 32 }, // tiller through the rudder pedals / keys: full below 3 m/s, none above 32 m/s
    vSpeeds: { vs0: 105, vs: 140, vref: 140, vapp: 145, v1: 140, vr: 145, v2: 152, vmca: 110, vy: 280, vmo: 340, mmo: 0.82, vle: 270, vlo: 235, vfe: [210, 190, 162] },
    approachTune: { flareAgl: 14, vs: { kp: 0.008, ki: 0.003, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(60 + h * 32) }, // assistant's flare (sim/ui/autopilot.js)
    // approach assistant: flaps 5 on the localizer, 15 on the glideslope, 30 for landing
    approachFlaps: { loc: 5 / 40, gs: 15 / 40, final: 30 / 40 },
    approachIas: { direct: 210, loc: 180, gs: 160 },
    startTrim: { takeoff: 0.12, approach: 0.1, cruise: -0.05 },
    takeoffFlap: 5 / 40,
    restHeight: 2.96,
    pilotEye: [-0.55, 0.78, -15.8],
    modelScale: S,
    modelToBody: { rotY: -Math.PI / 2, scale: S, offset: OFF },
    minRunway: 1800,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha). Wing root at the fuselage side |x| 1.88; panels split at |x| 6.0
      { name: 'wingLI', part: 'leftWingInner', pos: [-3.9, -0.45, -1.39], side: -1, area: 34, chord: 5.1, AR: 9.4, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 1.5, dihedral: 6, sweep: 25, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-10.6, 0.2, 2.05], side: -1, area: 28.3, chord: 2.9, AR: 9.4, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 25, flap: true, spoiler: true, aileron: 0.5 },
      { name: 'wingRI', part: 'rightWingInner', pos: [3.9, -0.45, -1.39], side: 1, area: 34, chord: 5.1, AR: 9.4, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 1.5, dihedral: 6, sweep: 25, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: [10.6, 0.2, 2.05], side: 1, area: 28.3, chord: 2.9, AR: 9.4, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 25, flap: true, spoiler: true, aileron: -0.5 },
      { name: 'hstab', part: 'hstab', pos: [0, 1.8, 17.71], side: 0, area: 32.8, chord: 2.7, AR: 6.3, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -1.3, sweep: 30, elevator: 0.6, downwash: 0.75 },
      { name: 'vstab', part: 'vstab', pos: [0, 4.8, 15.8], side: 0, vertical: true, area: 26.4, chord: 4.6, AR: 1.9, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 35, rudder: 0.55 },
    ],
    fuselageCdA: [20, 22, 1.5],
    fuselagePos: [0, 0.1, 0],
    // Gear: tire bottom with the strut extended (model pose). Mains = 2 wheels each, modelled as one tire per side.
    gear: [
      { name: 'nose', pos: [0, -3.03, -14.595], k: 1.3e6, c: 60000, steer: true, radius: 0.34, wheelI: 4,
        oleo: { tireK: 1.3e6, preload: 22400, stroke: 0.3, gamma: 1.3, cc: [8000, 16000], cr: [24000, 14000], kBottom: 1e7 },
        limit: [230000, 340000], rise: 0.12, fStatic: 38000, stub: [0, -1.75, -14.6] },
      { name: 'left', pos: [-2.87, -3.09, 1.25], k: 6.3e6, c: 200000, brake: true, radius: 0.565, wheelI: 50, brakeTorque: 80000,
        oleo: { tireK: 6.3e6, preload: 159000, stroke: 0.36, gamma: 1.3, cc: [55000, 110000], cr: [160000, 90000], kBottom: 5e7 },
        limit: [1.7e6, 2.5e6], rise: 0.2, fStatic: 285000, stub: [-2.6, -1.6, 0.95] },
      { name: 'right', pos: [2.87, -3.09, 1.25], k: 6.3e6, c: 200000, brake: true, radius: 0.565, wheelI: 50, brakeTorque: 80000,
        oleo: { tireK: 6.3e6, preload: 159000, stroke: 0.36, gamma: 1.3, cc: [55000, 110000], cr: [160000, 90000], kBottom: 5e7 },
        limit: [1.7e6, 2.5e6], rise: 0.2, fStatic: 285000, stub: [2.6, -1.6, 0.95] },
    ],
    tireFnMax: 4e6,
    fuselageCap: [1.1e7, 5e8],
    fireImpact: 8e6,
    wingLoad: [3.2, -1.4, 4.5, -2.0],
    parts: {
      leftWingInner: { mass: 2600, pivot: [-1.9, -0.8, 0.2], centroid: [-3.9, -0.6, 0.0], bounds: [[-6.0, -2.7, -5.8], [-1.85, 0.1, 3.0]], cap: 450000, fcap: 9e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 1800, pivot: [-6.0, -0.2, 1.0], centroid: [-10.5, 0.2, 2.2], bounds: [[-17.9, -0.4, -1.2], [-6.0, 2.9, 6.3]], cap: 220000, fcap: 4.5e6 },
      rightWingInner: { mass: 2600, pivot: [1.9, -0.8, 0.2], centroid: [3.9, -0.6, 0.0], bounds: [[1.85, -2.7, -5.8], [6.0, 0.1, 3.0]], cap: 450000, fcap: 9e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 1800, pivot: [6.0, -0.2, 1.0], centroid: [10.5, 0.2, 2.2], bounds: [[6.0, -0.4, -1.2], [17.9, 2.9, 6.3]], cap: 220000, fcap: 4.5e6 },
      hstab: { mass: 700, pivot: [0, 1.2, 16.5], centroid: [0, 1.7, 18.5], bounds: [[-7.2, 0.9, 15.4], [7.2, 2.4, 21.0]], cap: 140000, fcap: 2.5e6 },
      vstab: { mass: 600, pivot: [0, 1.6, 13.5], centroid: [0, 4.6, 17.0], bounds: [[-0.45, 1.6, 8.4], [0.45, 9.3, 20.5]], cap: 180000, fcap: 3e6 },
    },
    hull: [
      ['noseTip', 0, -0.2, -18.68, 'fuselage', 0.6], ['noseChin', 0, -1.1, -17.6, 'fuselage', 0.6],
      ['bellyF', 0, -1.65, -14.6, 'fuselage', 0.15], ['bellyF2', 0, -1.72, -9.0, 'fuselage', 0.1],
      ['bellyM', 0, -1.72, -3.0, 'fuselage', 0.1], ['bellyM2', 0, -1.72, 3.5, 'fuselage', 0.1], ['bellyA', 0, -1.68, 8.0, 'fuselage', 0.1],
      ['tail1', 0, -1.54, 10.0, 'fuselage', 0.1], ['tailSkid', 0, -1.1, 12.8, 'fuselage', 0.15], ['tailcone', 0, -0.24, 16.0, 'fuselage', 0.2],
      ['tailEnd', 0, 1.1, 20.0, 'fuselage', 0.2],
      ['roofF', 0, 2.15, -12.6, 'fuselage', 0.3], ['roofM', 0, 2.29, -2.0, 'fuselage', 0.3], ['roofA', 0, 2.29, 8.0, 'fuselage', 0.3],
      ['noseStub', 0, -1.75, -14.6, 'noseGear', 1.0],
      ['finTip', 0, 9.2, 20.3, 'vstab', 0.5],
      ...mirror([
        ['sideFL', -1.84, 0.3, -10.0, 'fuselage', 0.2], ['sideAL', -1.84, 0.3, 6.0, 'fuselage', 0.2],
        ['bellyFL', -1.3, -1.35, -8.0, 'fuselage', 0.15], ['bellyAL', -1.3, -1.35, 5.0, 'fuselage', 0.15],
        ['nacelleLF', -4.84, -2.56, -4.6, 'leftWingInner', 0.35], ['nacelleLA', -4.84, -2.45, -2.2, 'leftWingInner', 0.3],
        ['nacelleLO', -6.1, -1.5, -4.6, 'leftWingInner', 0.3],
        ['wingLRootLE', -2.2, -0.75, -3.6, 'leftWingInner', 0.4], ['wingLMidLE', -6.0, -0.4, -1.6, 'leftWingInner', 0.4],
        ['wingLMidTE', -6.0, -0.4, 2.6, 'leftWingInner', 0.2],
        ['wingLOutLE', -11.7, 0.25, 1.68, 'leftWingOuter', 0.4], ['wingLOutTE', -11.7, 0.25, 4.38, 'leftWingOuter', 0.2],
        ['wingTipL', -16.5, 0.8, 5.3, 'leftWingOuter', 0.4], ['wingletL', -17.8, 2.8, 6.2, 'leftWingOuter', 0.4],
        ['hstabL', -7.15, 2.27, 20.6, 'hstab', 0.3],
        ['leftStub', -2.6, -1.6, 0.95, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0.2, -16.0, 25, 1.5, 8, 1.0, 0.006, 'fuselage'],
      ['cabinF', 0, 0.25, -9.0, 110, 1.95, 30, 0.6, 0.005, 'fuselage'],
      ['cabinM', 0, 0.25, -1.0, 110, 1.95, 30, 0.4, 0.005, 'fuselage'],
      ['cabinA', 0, 0.25, 7.0, 100, 1.95, 30, 0.3, 0.005, 'fuselage'],
      ['aft', 0, 0.6, 13.0, 40, 1.5, 14, 0.2, 0.005, 'fuselage'],
      ['tailcone', 0, 1.2, 17.5, 10, 0.9, 5, 0.1, 0.005, 'fuselage'],
      ['hstab', 0, 1.8, 18.5, 2, 0.15, 30, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', -4.84, -1.42, -3.5, 6, 1.0, 5, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', -3.9, -0.5, 0.0, 14, 0.3, 30, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', -10.5, 0.2, 2.5, 8, 0.2, 25, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B737.toBody = toBody;
})();
