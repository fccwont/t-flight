// Lockheed SR-71A Blackbird flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.SR71. Flown through the FLCS in sim/f22/fcs.js (game simplification of the real SAS + autopilot),
// engines in sim/f22/engine.js (2x Pratt & Whitney J58 with afterburner -> fm.jetThrust).
//
// Real aircraft: length 32.74 m, span 16.94 m, height 5.64 m, wing 170 m^2 (delta, LE sweep 52 deg + chines),
// empty ~30 600 kg, max takeoff 78 000 kg, fuel ~36 000 kg (JP-7). J58: ~111 kN dry / ~151 kN wet each; above
// ~M2 the inlets (moving spikes + bypass doors) make most of the thrust, so the engine is modelled with a steep ram
// recovery table and a high compressor-inlet temperature limit. Cruise M3.2 at 80 000 ft, takeoff ~210 kt,
// approach ~175 kt / touchdown ~155 kt, drag chute. Two all-moving canted fins (rudders), inboard + outboard elevons.
//
// Geometry from the visual model (Sketchfab "Lockheed SR-71 Blackbird" by helijah, Sketchfab Standard license):
// metres, nose -X, up +Y, left wing +Z. CG at model (5.25, -0.9, 0):
//   body = (-mz, my + 0.9, mx - 5.25)
// Gear (as modelled, struts extended): main tires bottom y -3.03 at mx 6.49 (3 wheels side by side, mz +-1.92..2.55),
// nose tires at mx -5.85 -> 10 % of the weight on the nose wheel.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const CG = [5.25, -0.9, 0];

  FS.SR71 = {
    name: 'SR-71A Blackbird',
    jet: true,
    // reference mass: empty 24 500 + crew / sensors 500 + fuel 30 000 kg (a tanker top-off is 36 000)
    mass: 55000,
    emptyMass: 24500, mtow: 78000, maxFuel: 36000, fuelRef: 30000,
    inertia: [2.0e6, 2.4e6, 5.0e5], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-4.2, 0.45, 7.5], maxThrust: 145000 },
      { name: 'right', pos: [4.2, 0.45, 7.5], maxThrust: 145000 },
    ],
    engineData: {
      count: 2, idle: 4500, mil: 110000, max: 145000, sfc: 2.0e-5,
      // J58: a turbo-ramjet in effect. Ram recovery climbs steeply with Mach (inlet spike + bypass); at M3.2 the
      // engines still give ~50 kN each in the 0.034 density ratio of 80 000 ft
      ramDry: [[0, 1], [0.5, 1.0], [0.9, 1.08], [1.4, 1.9], [2.0, 2.9], [2.6, 3.7], [3.0, 4.05], [3.3, 4.1], [3.6, 3.7]],
      ramAB: [[0, 1], [0.5, 1.05], [0.9, 1.15], [1.4, 2.3], [2.0, 3.4], [2.6, 4.2], [3.0, 4.55], [3.3, 4.6], [3.6, 4.1]],
      lapse: 0.75,
      t2Limit: 700, // bleed-bypass J58: runs at 427 degC compressor inlet at M3.2
      apuName: 'AG330 start cart',
    },
    fcs: { alphaMax: 14, gMax: 3.0, gMin: -1.0, pMax: 60, lift: 2.4, onSpeed: 10, gainPitch: 1.6, gainRoll: 1.4 },
    maxRPM: 2700,
    // no flaps (elevons droop a little with the gear down)
    flapNotches: [0, 1], flapMaxDeg: 5, flapTime: 2,
    flapEffect: { cl: 0.05, stall: 0, cm: 0.0, cd: 0.004 },
    // no speed brake: the "speedbrake" is the drag chute (main allows it on the ground / below 200 kt only; the
    // visuals jettison it above 220 kt and after the rollout). Drag on the fin surface: ~40 m^2 at full bloom
    speedbrake: { cd: 3.0, liftDump: 0, cm: 0, time: 2.2 },
    gearTransit: 8, gearRetractRise: 0.7,
    gearCdA: 1.6, doorCdA: 0.5, gearDragPos: [0, -1.4, -3],
    stabTrim: 0,
    mach: { mcr: 0.86, tuck: 0, stall: 2, wave: { mdd: 0.88, mPeak: 1.15, peak: 0.012, sup: 0.5 } },
    downwashAR: 1.7,
    munk: [60, 70],
    ref: { area: 170, chord: 14, span: 16.94 },
    rateDamp: [-4.0, -0.16, -0.08],
    groundEffect: { h: 2.0, span: 16 },
    steer: { deg: 35, v0: 4, v1: 40 },
    vSpeeds: { vs: 135, vref: 165, vr: 210, vlo: 300, vle: 300, vmo: 450, mmo: 3.3 },
    restHeight: 1.97,
    pilotEye: [0, 0.72, -15.5],
    cg: CG,
    modelToBody: { rotY: -Math.PI / 2, scale: 1, offset: [0, 0.9, -5.25] },
    surfaces: [
      // [0] and [2] = inner wing (fm.alpha): delta between the fuselage / chines and the nacelles
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.4, -0.05, 1.2], side: -1, area: 55, chord: 12, AR: 1.7, cl0: 0.02, cm0: -0.004, cd0: 0.0045, stall: 24, incidence: 0, dihedral: 0, sweep: 52 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-6.6, -0.15, 3.8], side: -1, area: 25, chord: 6, AR: 1.7, cl0: 0.02, cm0: -0.004, cd0: 0.0045, stall: 22, incidence: 0, dihedral: 0, sweep: 52 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.4, -0.05, 1.2], side: 1, area: 55, chord: 12, AR: 1.7, cl0: 0.02, cm0: -0.004, cd0: 0.0045, stall: 24, incidence: 0, dihedral: 0, sweep: 52 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [6.6, -0.15, 3.8], side: 1, area: 25, chord: 6, AR: 1.7, cl0: 0.02, cm0: -0.004, cd0: 0.0045, stall: 22, incidence: 0, dihedral: 0, sweep: 52 },
      // forebody chines (lift ahead of the CG)
      { name: 'chines', part: 'fuselage', pos: [0, 0.1, -6.5], side: 0, area: 30, chord: 14, AR: 0.9, cl0: 0, cm0: 0, cd0: 0.003, stall: 30, incidence: 0, sweep: 72 },
      // elevons: pitch + roll (inboard between fuselage and nacelle, outboard behind the outer wing)
      { name: 'elevonIL', part: 'leftWingInner', pos: [-2.3, -0.1, 8.6], side: 0, area: 6, chord: 1.4, AR: 1.5, cl0: 0, cm0: 0, cd0: 0.005, stall: 22, incidence: 0, sweep: 25, elevator: 1.8, aileron: 0.8, flap: true },
      { name: 'elevonOL', part: 'leftWingOuter', pos: [-6.7, -0.2, 8.35], side: 0, area: 5, chord: 1.6, AR: 2.0, cl0: 0, cm0: 0, cd0: 0.005, stall: 22, incidence: 0, sweep: 25, elevator: 1.5, aileron: 1.4 },
      { name: 'elevonIR', part: 'rightWingInner', pos: [2.3, -0.1, 8.6], side: 0, area: 6, chord: 1.4, AR: 1.5, cl0: 0, cm0: 0, cd0: 0.005, stall: 22, incidence: 0, sweep: 25, elevator: 1.8, aileron: -0.8, flap: true },
      { name: 'elevonOR', part: 'rightWingOuter', pos: [6.7, -0.2, 8.35], side: 0, area: 5, chord: 1.6, AR: 2.0, cl0: 0, cm0: 0, cd0: 0.005, stall: 22, incidence: 0, sweep: 25, elevator: 1.5, aileron: -1.4 },
      // two all-moving fins canted 15 deg inboard on the nacelles, lumped (projected area); the drag chute hangs here
      { name: 'vstab', part: 'vstab', pos: [0, 2.2, 7.0], side: 0, vertical: true, area: 13, chord: 4.6, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.005, stall: 26, incidence: 0, sweep: 45, rudder: 1.0, spoiler: true },
    ],
    fuselageCdA: [22, 45, 0.9], // side, vertical, frontal
    fuselagePos: [0, 0.2, -1.5],
    gear: [
      { name: 'nose', pos: [0, -2.13, -11.095], k: 400000, c: 40000, steer: true, radius: 0.325, wheelI: 1.2,
        oleo: { tireK: 2.0e6, preload: 32000, stroke: 0.3, gamma: 1.3, cc: [10000, 20000], cr: [30000, 18000], kBottom: 1e7 },
        limit: [400000, 600000], rise: 0.15, fStatic: 54000, stub: [0, -0.3, -11.1] },
      { name: 'left', pos: [-2.235, -2.13, 1.24], k: 2.0e6, c: 120000, brake: true, radius: 0.335, wheelI: 30, brakeTorque: 30000,
        oleo: { tireK: 8.0e6, preload: 133000, stroke: 0.35, gamma: 1.3, cc: [47000, 94000], cr: [136000, 77000], kBottom: 5e7 },
        limit: [1.5e6, 2.2e6], rise: 0.2, fStatic: 243000, stub: [-2.24, -0.1, 1.15] },
      { name: 'right', pos: [2.235, -2.13, 1.24], k: 2.0e6, c: 120000, brake: true, radius: 0.335, wheelI: 30, brakeTorque: 30000,
        oleo: { tireK: 8.0e6, preload: 133000, stroke: 0.35, gamma: 1.3, cc: [47000, 94000], cr: [136000, 77000], kBottom: 5e7 },
        limit: [1.5e6, 2.2e6], rise: 0.2, fStatic: 243000, stub: [2.24, -0.1, 1.15] },
    ],
    tireFnMax: 3.5e6,
    fuselageCap: [9e6, 4.0e8],
    fireImpact: 6e6,
    wingLoad: [4.0, -2.0, 6.0, -3.0],
    parts: {
      leftWingInner: { mass: 2200, pivot: [-1.6, -0.1, 1.0], centroid: [-3.0, 0.0, 2.5], bounds: [[-5.2, -1.0, -6.5], [-1.5, 1.6, 9.3]], cap: 400000, fcap: 7e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 900, pivot: [-5.1, -0.2, 3.5], centroid: [-6.6, -0.2, 5.5], bounds: [[-8.5, -0.5, 0.0], [-5.1, 0.2, 9.4]], cap: 160000, fcap: 2.8e6 },
      rightWingInner: { mass: 2200, pivot: [1.6, -0.1, 1.0], centroid: [3.0, 0.0, 2.5], bounds: [[1.5, -1.0, -6.5], [5.2, 1.6, 9.3]], cap: 400000, fcap: 7e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 900, pivot: [5.1, -0.2, 3.5], centroid: [6.6, -0.2, 5.5], bounds: [[5.1, -0.5, 0.0], [8.5, 0.2, 9.4]], cap: 160000, fcap: 2.8e6 },
      hstab: { mass: 100, pivot: [0, 0.5, 9.0], centroid: [0, 0.5, 9.5], bounds: [[-0.3, 0.3, 9.0], [0.3, 0.6, 9.6]], cap: 1e9, fcap: 1e12 },
      vstab: { mass: 600, pivot: [0, 1.7, 6.8], centroid: [0, 2.6, 7.0], bounds: [[-4.1, 1.6, 4.5], [4.1, 3.7, 9.3]], cap: 100000, fcap: 1.8e6 },
    },
    hull: [
      ['noseTip', 0, 0.1, -21.6, 'fuselage', 0.6], ['noseChin', 0, -0.6, -17.0, 'fuselage', 0.4],
      ['bellyF', 0, -1.4, -12.0, 'fuselage', 0.15], ['bellyM', 0, -1.52, -5.0, 'fuselage', 0.1], ['bellyA', 0, -1.4, 3.0, 'fuselage', 0.1],
      ['tailcone', 0, -0.3, 11.6, 'fuselage', 0.3], ['canopy', 0, 1.0, -15.5, 'fuselage', 0.3], ['spine', 0, 1.15, -4.0, 'fuselage', 0.3],
      ['noseStub', 0, -0.3, -11.1, 'noseGear', 1.0],
      ...mirror([
        ['chineL', -2.6, -0.1, -8.0, 'fuselage', 0.3],
        ['nacelleLF', -4.2, -0.55, -3.5, 'leftWingInner', 0.3], ['nacelleLA', -4.2, -0.55, 7.0, 'leftWingInner', 0.3],
        ['nacelleLO', -5.1, 0.4, 2.0, 'leftWingInner', 0.3], ['spikeL', -4.2, 0.2, -4.2, 'leftWingInner', 0.5],
        ['wingTipL', -8.4, -0.3, 8.6, 'leftWingOuter', 0.5], ['wingLMid', -6.5, -0.3, 4.0, 'leftWingOuter', 0.3],
        ['finTipL', -3.6, 3.6, 8.9, 'vstab', 0.5],
        ['leftStub', -2.24, -0.1, 1.15, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0.0, -15.0, 8, 0.7, 10, 0.4, 0.02, 'fuselage'],
      ['bodyF', 0, -0.3, -7.0, 28, 1.0, 28, 0.3, 0.012, 'fuselage'],
      ['body', 0, -0.3, 1.0, 32, 1.0, 34, 0.2, 0.012, 'fuselage'],
      ['bodyA', 0, -0.2, 7.5, 12, 0.8, 16, 0.1, 0.012, 'fuselage'],
      ...mirror([
        ['nacelleL', -4.2, 0.4, 2.5, 14, 0.95, 14, 0.15, 0.03, 'leftWingInner'],
        ['wingLO', -6.6, -0.2, 5.5, 3, 0.15, 25, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
  };
})();
