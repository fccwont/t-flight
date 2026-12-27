// Lockheed F-117A Nighthawk flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.F117. Flown through the FLCS in sim/f22/fcs.js (the real jet is quad fly-by-wire: it is unstable in
// pitch and yaw), engines in sim/f22/engine.js (2x GE F404-F1D2, no afterburner).
//
// Real aircraft: length 20.09 m, span 13.21 m, height 3.78 m, wing 84.8 m^2 (LE sweep 67.5 deg, AR 2.06),
// empty 13 380 kg, MTOW 23 810 kg, internal fuel ~8 200 kg, F404-F1D2: 48 kN each. Vmax M0.92, ceiling 45 000 ft,
// +6 g. Faceted flying-wing / lifting-body: 4 elevons (pitch + roll), all-moving V-tail ruddervators (pitch + yaw),
// no flaps, no speed brakes; approach ~160 kt at high AoA. Two weapons bays (one 2 000 lb bomb each).
//
// Geometry from the visual model (Sketchfab "F-117A Nighthawk - Game-Ready Jet" by xFORTUNAx, CC-BY-4.0): metres,
// nose -Z, right +X, up +Y (= the body frame), tires on y = -1.62; CG at model (0, 0.5, 0.2): body = model - CG.
// Gear: nose tire (0, -1.62, -6.05), mains (+-2.01, -1.62, 1.05) -> 12 % of the weight on the nose. The flight-model
// tire points sit one static stroke below the modelled tires.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.F117 = {
    name: 'F-117A Nighthawk',
    jet: true,
    // reference mass: empty 13 380 + pilot 100 + 2 x 2 000 lb bombs 1 800 + fuel 4 500 kg
    mass: 19780,
    emptyMass: 13380, mtow: 23810, maxFuel: 8200, fuelRef: 4500,
    inertia: [170000, 240000, 70000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-0.9, 0.0, 2.6], maxThrust: 48000 },
      { name: 'right', pos: [0.9, 0.0, 2.6], maxThrust: 48000 },
    ],
    engineData: {
      count: 2, idle: 2500, mil: 48000, max: 48000, ab: false, sfc: 2.1e-5,
      // F404 without afterburner, buried behind screened inlets and slot exhausts (some ram / installation losses)
      ramDry: [[0, 1], [0.4, 0.92], [0.7, 0.95], [0.9, 1.0], [1.0, 1.0]],
      ramAB: [[0, 1], [1, 1]],
      t2Limit: 340,
    },
    fcs: { alphaMax: 18, gMax: 6, gMin: -2.4, pMax: 110, lift: 2.9, onSpeed: 10, gainPitch: 1.3, gainRoll: 1.3 },
    maxRPM: 2700,
    // no flaps: the elevons droop a little with the gear down (FLCS)
    flapNotches: [0, 1], flapMaxDeg: 8, flapTime: 2,
    flapEffect: { cl: 0.08, stall: 0, cm: 0.0, cd: 0.006 },
    // no speed brakes either: the ruddervators split (drag only, on the tail)
    speedbrake: { cd: 0.18, liftDump: 0, cm: 0, time: 1.2 },
    gearTransit: 6, gearRetractRise: 0.6,
    gearCdA: 0.8, doorCdA: 0.4, gearDragPos: [0, -1.5, -1],
    stabTrim: 0,
    mach: { mcr: 0.8, tuck: 0, stall: 3, wave: { mdd: 0.86, mPeak: 1.0, peak: 0.05, sup: 0.8 } },
    downwashAR: 2.1,
    munk: [14, 16],
    ref: { area: 84.8, chord: 7.0, span: 13.21 },
    rateDamp: [-3.2, -0.15, -0.08],
    groundEffect: { h: 1.6, span: 12 },
    steer: { deg: 50, v0: 4, v1: 35, g: 0.35 }, // (g: without it 0.4 s of full pedal at 145 kt turned the nose by 10 degrees, now 0.8)
    vSpeeds: { vs: 135, vref: 160, vr: 165, vlo: 260, vle: 260, vmo: 600, mmo: 0.92 },
    restHeight: 2.12,
    pilotEye: [0, typeof location !== 'undefined' && /[?&]pit=old(&|$)/.test(location.search) ? 0.88 : 1.1, -4.72], // (the former office, ?pit=old, was drawn for a lower seat)
    surfaces: [
      // [0] and [2] = inner wing (fm.alpha). Faceted lifting body: low lift slope, high stall AoA
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.0, 0.0, -0.6], side: -1, area: 30, chord: 9.5, AR: 2.06, cl0: 0.03, cm0: -0.005, cd0: 0.0075, stall: 30, incidence: 0, dihedral: 0, sweep: 67.5 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.7, -0.3, 2.9], side: -1, area: 12, chord: 4.2, AR: 2.06, cl0: 0.03, cm0: -0.005, cd0: 0.0075, stall: 28, incidence: 0, dihedral: 0, sweep: 67.5 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.0, 0.0, -0.6], side: 1, area: 30, chord: 9.5, AR: 2.06, cl0: 0.03, cm0: -0.005, cd0: 0.0075, stall: 30, incidence: 0, dihedral: 0, sweep: 67.5 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.7, -0.3, 2.9], side: 1, area: 12, chord: 4.2, AR: 2.06, cl0: 0.03, cm0: -0.005, cd0: 0.0075, stall: 28, incidence: 0, dihedral: 0, sweep: 67.5 },
      // elevons on the trailing edges: pitch + roll
      { name: 'elevonIL', part: 'leftWingInner', pos: [-3.96, -0.4, 3.3], side: 0, area: 3.6, chord: 1.2, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.006, stall: 22, incidence: 0, sweep: 45, elevator: 1.5, aileron: 1.0, flap: true },
      { name: 'elevonOL', part: 'leftWingOuter', pos: [-5.44, -0.45, 4.8], side: 0, area: 2.8, chord: 1.1, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.006, stall: 22, incidence: 0, sweep: 45, elevator: 1.2, aileron: 1.6 },
      { name: 'elevonIR', part: 'rightWingInner', pos: [3.96, -0.4, 3.3], side: 0, area: 3.6, chord: 1.2, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.006, stall: 22, incidence: 0, sweep: 45, elevator: 1.5, aileron: -1.0, flap: true },
      { name: 'elevonOR', part: 'rightWingOuter', pos: [5.44, -0.45, 4.8], side: 0, area: 2.8, chord: 1.1, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.006, stall: 22, incidence: 0, sweep: 45, elevator: 1.2, aileron: -1.6 },
      // V-tail (two all-moving ruddervators canted 50 deg from vertical) as its horizontal + vertical projections
      { name: 'hstab', part: 'hstab', pos: [0, 1.2, 6.4], side: 0, area: 6.5, chord: 3.2, AR: 1.6, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 55, elevator: 1.1, downwash: 0.35 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.3, 6.4], side: 0, vertical: true, area: 5.0, chord: 3.2, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 55, rudder: 1.0, spoiler: true },
    ],
    fuselageCdA: [12, 40, 1.5], // side, vertical, frontal
    fuselagePos: [0, 0, -0.5],
    gear: [
      { name: 'nose', pos: [0, -2.2, -6.25], k: 260000, c: 26000, steer: true, radius: 0.31, wheelI: 0.6,
        oleo: { tireK: 1.8e6, preload: 12000, stroke: 0.28, gamma: 1.3, cc: [25000, 35000], cr: [50000, 30000], kBottom: 9e6 },
        limit: [1.5e6, 2.2e6], rise: 0.15, fStatic: 23300, stub: [0, -0.7, -6.25] },
      { name: 'left', pos: [-2.01, -2.2, 0.85], k: 700000, c: 52000, brake: true, radius: 0.38, wheelI: 4, brakeTorque: 17000,
        oleo: { tireK: 3.4e6, preload: 50000, stroke: 0.32, gamma: 1.3, cc: [24000, 44000], cr: [70000, 38000], kBottom: 1.5e7 },
        limit: [900000, 1300000], rise: 0.2, fStatic: 85400, stub: [-2.0, -0.7, 0.85] },
      { name: 'right', pos: [2.01, -2.2, 0.85], k: 700000, c: 52000, brake: true, radius: 0.38, wheelI: 4, brakeTorque: 17000,
        oleo: { tireK: 3.4e6, preload: 50000, stroke: 0.32, gamma: 1.3, cc: [24000, 44000], cr: [70000, 38000], kBottom: 1.5e7 },
        limit: [900000, 1300000], rise: 0.2, fStatic: 85400, stub: [2.0, -0.7, 0.85] },
    ],
    tireFnMax: 2.0e6,
    fuselageCap: [4e6, 2.0e8],
    fireImpact: 2.8e6,
    wingLoad: [4.4, -2.0, 6.6, -3.0],
    parts: {
      leftWingInner: { mass: 900, pivot: [-1.2, -0.3, 0], centroid: [-2.6, -0.2, 0.5], bounds: [[-4.0, -0.7, -6.0], [-1.0, 0.5, 5.0]], cap: 180000, fcap: 3.2e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 400, pivot: [-4.0, -0.4, 2.5], centroid: [-5.0, -0.4, 3.5], bounds: [[-6.6, -0.6, 0.5], [-4.0, 0.0, 6.2]], cap: 90000, fcap: 1.6e6 },
      rightWingInner: { mass: 900, pivot: [1.2, -0.3, 0], centroid: [2.6, -0.2, 0.5], bounds: [[1.0, -0.7, -6.0], [4.0, 0.5, 5.0]], cap: 180000, fcap: 3.2e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 400, pivot: [4.0, -0.4, 2.5], centroid: [5.0, -0.4, 3.5], bounds: [[4.0, -0.6, 0.5], [6.6, 0.0, 6.2]], cap: 90000, fcap: 1.6e6 },
      hstab: { mass: 100, pivot: [0, 0.8, 3.5], centroid: [0, 1.1, 6.4], bounds: [[-0.3, 0.6, 3.0], [0.3, 1.0, 4.0]], cap: 1e9, fcap: 1e12 },
      vstab: { mass: 300, pivot: [0, 0.8, 3.5], centroid: [0, 1.3, 6.4], bounds: [[-2.1, 0.6, 2.8], [2.1, 1.8, 9.8]], cap: 70000, fcap: 1.2e6 },
    },
    hull: [
      ['noseTip', 0, -0.5, -10.2, 'fuselage', 0.6], ['chin', 0, -0.62, -8.0, 'fuselage', 0.4],
      ['bellyF', 0, -0.66, -4.0, 'fuselage', 0.1], ['bellyM', 0, -0.66, 0.0, 'fuselage', 0.1], ['bellyA', 0, -0.6, 4.0, 'fuselage', 0.1],
      ['canopy', 0, 1.46, -4.5, 'fuselage', 0.3], ['spine', 0, 1.1, -1.0, 'fuselage', 0.3], ['exhaust', 0, -0.3, 5.6, 'fuselage', 0.2],
      ['noseStub', 0, -0.7, -6.25, 'noseGear', 1.0],
      ...mirror([
        ['wingLRoot', -2.5, -0.5, -2.0, 'leftWingInner', 0.3], ['wingLMid', -3.6, -0.5, 1.5, 'leftWingInner', 0.3],
        ['tipL', -6.5, -0.5, 6.1, 'leftWingOuter', 0.5], ['tipLF', -6.0, -0.5, 4.6, 'leftWingOuter', 0.4],
        ['tailTipL', -2.0, 1.7, 9.5, 'vstab', 0.5],
        ['leftStub', -2.0, -0.7, 0.85, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.3, -7.5, 3.0, 0.5, 4, 0.3, 0.02, 'fuselage'],
      ['body', 0, -0.2, -2.0, 18, 0.8, 18, 0.2, 0.012, 'fuselage'],
      ['bodyA', 0, -0.2, 3.0, 14, 0.7, 14, 0.1, 0.012, 'fuselage'],
      ...mirror([
        ['wingLI', -3.0, -0.3, 1.0, 6, 0.3, 20, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -5.2, -0.4, 4.0, 2, 0.2, 10, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    // no tail hook / launch bar: land-based only (the real jet has an emergency hook; not modelled)
  };
})();
