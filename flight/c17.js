// Boeing (McDonnell Douglas) C-17A Globemaster III flight-model spec for FS.FlightModel (flight/fdm.js). Classic
// script, load after fdm.js: gives window.FS.C17. Flown through the FLCS in sim/f22/fcs.js (fly-by-wire with
// transport limits) like the A400M; the four F117-PW-100 turbofans are run by sim/f22/engine.js (no afterburner).
//
// Real aircraft: span 51.75 m, length 53.04 m, height 16.79 m, wing 353 m^2 (AR 7.6, 25 deg sweep), empty
// 128 100 kg, fuel 134 556 kg, payload 77 500 kg, MTOW 265 350 kg. 4 x F117-PW-100, 180 kN each. Cruise M0.76-0.77,
// ceiling 45 000 ft. Externally blown flaps (engine exhaust over the slotted flaps): approach ~ 115-125 kt at
// landing weight, short-field. High wing, T-tail, aft cargo ramp, 2 x 2 rows of triple-wheel main bogies in the
// side sponsons, twin nose wheels.
//
// Geometry from the visual model (Sketchfab "c17 Globemaster with animation" by pilotcandle5470, CC-BY-4.0):
// model space nose +Z, left +X, up +Y, tires on y = 0, scale 1/1.14; CG at model (z 2.9 ~ 35 % MAC, y 3.8):
//   body = 1.14 * (-mx, my - 3.8, 2.9 - mz)
// Gear: nose tires model z 18.35, main bogie rows z 2.0 / -0.47, x 2.0..4.3 -> 12 % on the nose wheels.
// The flight-model tire points sit one static stroke below the modelled tires (rest = model on the ground).
(function () {
  const FS = window.FS || (window.FS = {});
  const S = 1.14, CGZ = 2.9, CGY = 3.8;
  const B = (x, y, z) => [+(-x * S).toFixed(3), +((y - CGY) * S).toFixed(3), +((CGZ - z) * S).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hullPt = (name, m, part, dig) => [name, ...B(...m), part, dig];

  FS.C17 = {
    name: 'C-17A Globemaster III',
    jet: true,
    transport: true,
    // reference mass: empty 128 100 + crew 400 + 8 cargo pallets 30 000 + fuel 41 500 kg
    mass: 200000,
    emptyMass: 128100, mtow: 265350, maxFuel: 134556, fuelRef: 41500,
    inertia: [1.25e7, 2.3e7, 1.2e7], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'eng1', pos: B(11.95, 3.24, 5.5), maxThrust: 180000 },
      { name: 'eng2', pos: B(6.48, 3.62, 8.5), maxThrust: 180000 },
      { name: 'eng3', pos: B(-6.48, 3.62, 8.5), maxThrust: 180000 },
      { name: 'eng4', pos: B(-11.95, 3.24, 5.5), maxThrust: 180000 },
    ],
    engineData: {
      count: 4, idle: 7000, mil: 180000, max: 180000, ab: false, sfc: 9.4e-6,
      // high-bypass turbofan: ram drag eats thrust with speed, density lapse ~0.8
      ramDry: [[0, 1], [0.2, 0.86], [0.4, 0.78], [0.6, 0.74], [0.8, 0.72], [0.9, 0.68]],
      lapse: 0.8,
      ramAB: [[0, 1], [1, 1]],
      t2Limit: 340,
      startOrder: [2, 1, 3, 0], // engine 3, 2, 4, 1
      apuName: 'APU',
    },
    fcs: { alphaMax: 15, gMax: 2.5, gMin: -1.0, pMax: 25, lift: 5.0, onSpeed: 8, gainPitch: 2.0, gainRoll: 1.4, noLaunch: true },
    maxRPM: 100,
    // externally blown flaps: half = take-off, full = landing (the engine exhaust over the flaps adds lift)
    flapNotches: [0, 0.5, 1], flapMaxDeg: 40, flapTime: 10,
    flapEffect: { cl: 1.45, stall: 0, cm: 0, cd: 0.06 },
    // spoilers: speedbrake in flight, lift dump on the ground
    speedbrake: { cd: 0.07, liftDump: 0.3, cm: 0, time: 1.5 },
    gearTransit: 9, gearRetractRise: 1.2,
    gearCdA: 6.0, doorCdA: 2.0, gearDragPos: [0, -3.4, 1.5],
    stabTrim: 0,
    mach: { mcr: 0.76, tuck: 0, stall: 3, wave: { mdd: 0.8, mPeak: 0.97, peak: 0.04, sup: 0.7 } },
    downwashAR: 7.6,
    munk: [160, 80],
    ref: { area: 353, chord: 7.0, span: 51.75 },
    rateDamp: [-3, -0.3, -0.15],
    groundEffect: { h: 6, span: 46 },
    steer: { deg: 60, v0: 4, v1: 30 },
    vSpeeds: { vs: 100, vref: 120, vr: 125, vlo: 250, vle: 250, vmo: 350, mmo: 0.825 },
    restHeight: 4.39,
    pilotEye: [-0.62, 1.43, -17.59], // left seat (the A400M-layout glass cockpit moved to the C-17 flight deck)
    modelScale: S, modelCG: [CGZ, CGY],
    surfaces: [
      // [0] and [2] = inner wing (fm.alpha): blown flaps + spoilers. Outer: ailerons
      { name: 'wingLI', part: 'leftWingInner', pos: [-6.84, 1.37, -1.71], side: -1, area: 105, chord: 8.5, AR: 7.6, cl0: 0.3, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 2, dihedral: -3, sweep: 25, flap: true, spoiler: true, aileron: 0.25 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-17.1, 0.57, 2.45], side: -1, area: 71.5, chord: 4.6, AR: 7.6, cl0: 0.3, cm0: -0.05, cd0: 0.0062, stall: 16, incidence: 1, dihedral: -3, sweep: 25, flap: true, aileron: 1.6 },
      { name: 'wingRI', part: 'rightWingInner', pos: [6.84, 1.37, -1.71], side: 1, area: 105, chord: 8.5, AR: 7.6, cl0: 0.3, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 2, dihedral: -3, sweep: 25, flap: true, spoiler: true, aileron: -0.25 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [17.1, 0.57, 2.45], side: 1, area: 71.5, chord: 4.6, AR: 7.6, cl0: 0.3, cm0: -0.05, cd0: 0.0062, stall: 16, incidence: 1, dihedral: -3, sweep: 25, flap: true, aileron: -1.6 },
      { name: 'hstabL', part: 'hstab', pos: [-5.0, 9.9, 30.1], side: 0, area: 58, chord: 4.6, AR: 5.8, cl0: 0, cm0: 0, cd0: 0.006, stall: 20, incidence: -1.5, sweep: 27, elevator: 1.0, downwash: 0.4 },
      { name: 'hstabR', part: 'hstab', pos: [5.0, 9.9, 30.1], side: 0, area: 58, chord: 4.6, AR: 5.8, cl0: 0, cm0: 0, cd0: 0.006, stall: 20, incidence: -1.5, sweep: 27, elevator: 1.0, downwash: 0.4 },
      { name: 'vstab', part: 'vstab', pos: [0, 5.9, 25.0], side: 0, vertical: true, area: 66, chord: 7.5, AR: 1.5, cl0: 0, cm0: 0, cd0: 0.006, stall: 24, incidence: 0, sweep: 35, rudder: 0.9 },
    ],
    fuselageCdA: [110, 220, 9.5], // side, vertical, frontal (frontal includes nacelles, sponsons)
    fuselagePos: [0, 0, 0],
    gear: [
      { name: 'nose', pos: [0, -4.53, -17.61], k: 900000, c: 90000, steer: true, radius: 0.6, wheelI: 8,
        oleo: { tireK: 9e6, preload: 140000, stroke: 0.45, gamma: 1.3, cc: [70000, 90000], cr: [160000, 80000], kBottom: 3e7 },
        limit: [2.6e6, 3.8e6], rise: 0.25, fStatic: 238000, stub: [0, -2.3, -17.61] },
      { name: 'left', pos: [-3.59, -4.54, 2.43], k: 7e6, c: 5e5, brake: true, radius: 0.8, wheelI: 120, brakeTorque: 320000,
        oleo: { tireK: 4e7, preload: 560000, stroke: 0.5, gamma: 1.3, cc: [320000, 450000], cr: [700000, 350000], kBottom: 1.5e8 },
        limit: [6.0e6, 8.8e6], rise: 0.3, fStatic: 862000, stub: [-3.59, -3.0, 2.43] },
      { name: 'right', pos: [3.59, -4.54, 2.43], k: 7e6, c: 5e5, brake: true, radius: 0.8, wheelI: 120, brakeTorque: 320000,
        oleo: { tireK: 4e7, preload: 560000, stroke: 0.5, gamma: 1.3, cc: [320000, 450000], cr: [700000, 350000], kBottom: 1.5e8 },
        limit: [6.0e6, 8.8e6], rise: 0.3, fStatic: 862000, stub: [3.59, -3.0, 2.43] },
    ],
    tireFnMax: 1.6e7,
    fuselageCap: [4.5e7, 2.2e9],
    fireImpact: 2.6e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 11000, pivot: [-4.0, 1.8, -2.5], centroid: [-6.84, 1.37, -1.71], bounds: [[-14.5, -1.5, -11], [-4.0, 2.6, 5]], cap: 4e6, fcap: 7e7, child: 'leftWingOuter' },
      leftWingOuter: { mass: 4500, pivot: [-14.5, 0.9, 1.5], centroid: [-17.1, 0.57, 2.45], bounds: [[-25.9, -1.6, -2.5], [-14.5, 1.4, 9.4]], cap: 1.8e6, fcap: 3.6e7 },
      rightWingInner: { mass: 11000, pivot: [4.0, 1.8, -2.5], centroid: [6.84, 1.37, -1.71], bounds: [[4.0, -1.5, -11], [14.5, 2.6, 5]], cap: 4e6, fcap: 7e7, child: 'rightWingOuter' },
      rightWingOuter: { mass: 4500, pivot: [14.5, 0.9, 1.5], centroid: [17.1, 0.57, 2.45], bounds: [[14.5, -1.6, -2.5], [25.9, 1.4, 9.4]], cap: 1.8e6, fcap: 3.6e7 },
      hstab: { mass: 2500, pivot: [0, 9.9, 26], centroid: [0, 9.9, 30], bounds: [[-10.7, 9.2, 24], [10.7, 11.8, 32.7]], cap: 7e5, fcap: 1e7 },
      vstab: { mass: 2800, pivot: [0, 3.5, 20], centroid: [0, 6.5, 26], bounds: [[-0.6, 2.4, 19], [0.6, 11.7, 32.6]], cap: 9e5, fcap: 1.4e7 },
    },
    hull: [
      hullPt('noseTip', [0, 2.9, 20.7], 'fuselage', 0.6), hullPt('noseChin', [0, 1.6, 19.5], 'fuselage', 0.6),
      hullPt('bellyF', [0, 0.9, 12], 'fuselage', 0.15), hullPt('bellyM', [0, 0.75, 2], 'fuselage', 0.1), hullPt('bellyA', [0, 1.0, -4], 'fuselage', 0.1),
      hullPt('tailStrike', [0, 2.2, -12], 'fuselage', 0.2), hullPt('tailCone', [0, 6.4, -25.6], 'fuselage', 0.3),
      hullPt('cockpit', [0, 6.6, 17], 'fuselage', 0.3), hullPt('spine', [0, 7.0, 2], 'fuselage', 0.3), hullPt('spineA', [0, 6.8, -12], 'fuselage', 0.2),
      hullPt('finTop', [0, 14.0, -24], 'vstab', 0.5),
      ['noseStub', 0, -2.3, -17.61, 'noseGear', 1.0],
      ...mirror([
        hullPt('sponsonL', [2.9, 0.9, 0.8], 'fuselage', 0.1), hullPt('sponsonLF', [2.8, 1.2, 5], 'fuselage', 0.1),
        hullPt('nacelleLO', [11.95, 2.3, 6.5], 'leftWingInner', 0.3), hullPt('nacelleLI', [6.48, 2.65, 9.5], 'leftWingInner', 0.3),
        hullPt('wingLRoot', [3.5, 5.3, 3], 'leftWingInner', 0.3), hullPt('wingLMid', [12, 4.8, 2], 'leftWingInner', 0.3),
        hullPt('tipL', [22.4, 3.6, -4.0], 'leftWingOuter', 0.5), hullPt('tipLF', [21.5, 3.6, -2.8], 'leftWingOuter', 0.5),
        hullPt('stabTipL', [9.3, 12.5, -24.5], 'hstab', 0.5),
        ['leftStub', -3.59, -3.0, 2.43, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.5, -15, 30, 1.0, 50, 0.8, 0.02, 'fuselage'],
      ['body', 0, -0.5, -4, 300, 1.8, 250, 1.0, 0.008, 'fuselage'],
      ['bodyA', 0, -0.2, 9, 160, 1.4, 130, 0.5, 0.008, 'fuselage'],
      ...mirror([
        ['wingLI', -6.84, 1.3, -1.7, 45, 0.5, 120, 0.3, 0.004, 'leftWingInner'],
        ['wingLO', -17.1, 0.5, 2.5, 18, 0.35, 70, 0.2, 0.004, 'leftWingOuter'],
      ]),
    ],
  };
})();
