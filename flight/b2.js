// Northrop Grumman B-2A Spirit flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.B2. Flown through the FLCS in sim/f22/fcs.js (same g / roll-rate command laws as the
// F-22 with bomber limits), engines in sim/f22/engine.js (4x F118-GE-100, no afterburner).
//
// Real aircraft: span 52.4 m, length 21.0 m, height 5.2 m, wing 478 m^2 (AR 5.7, LE sweep 33 deg), empty 71 700 kg,
// internal fuel 75 750 kg, MTOW 170 600 kg, F118: 77 kN each. Vmax ~M0.95 (high subsonic), cruise M0.85,
// ceiling 50 000 ft. Tailless flying wing: pitch / roll by elevons + the centre "beaver tail" (GLAS), yaw by the
// split drag rudders at the tips (no fin: yaw stability comes from the FLCS).
//
// Geometry from the visual model (Sketchfab "Northrop Grumman B-2 Spirit - FREE" by bohmerang, CC-BY-NC-SA-4.0):
// model units 0.1 m, nose +X, right wing +Z, up +Y; CG at model (x -2, y 1):
//   body = (0.1 mz, 0.1 (my - 1), -0.1 (mx + 2))
// Gear (as modelled, struts static): nose tire bottom model (83, -31.05, 0), mains (-11.3, -30.69, +-60.5)
// -> 10 % of the weight on the nose. Flight-model tire points sit one static stroke below the modelled tires.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const le = (s) => -9.76 + 0.649 * s; // body z of the leading edge at span s (m)

  FS.B2 = {
    name: 'B-2A Spirit',
    jet: true,
    bomber: true,
    // reference mass: empty 71 700 + crew 200 + weapons 18 000 (16 x GBU-31) + fuel 30 000 kg
    mass: 119900,
    emptyMass: 71700, mtow: 170600, maxFuel: 75750, fuelRef: 30000,
    inertia: [2.7e6, 1.25e7, 9.8e6], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'eng1', pos: [-6.1, 0.4, 3.6], maxThrust: 77000 },
      { name: 'eng2', pos: [-4.3, 0.4, 3.2], maxThrust: 77000 },
      { name: 'eng3', pos: [4.3, 0.4, 3.2], maxThrust: 77000 },
      { name: 'eng4', pos: [6.1, 0.4, 3.6], maxThrust: 77000 },
    ],
    engineData: {
      count: 4, idle: 3000, mil: 77000, max: 77000, ab: false, sfc: 1.75e-5,
      // F118: high-bypass-ish dry turbofan (no supersonic intake)
      ramDry: [[0, 1], [0.4, 0.86], [0.7, 0.86], [0.9, 0.9], [1.0, 0.92]],
      ramAB: [[0, 1], [1, 1]],
      t2Limit: 330,
    },
    fcs: { alphaMax: 13, gMax: 2.5, gMin: -1.0, pMax: 35, lift: 4.6, onSpeed: 8, gainPitch: 1.6, gainRoll: 3.5, noLaunch: true },
    maxRPM: 2700,
    // no flaps: the elevons droop a little with the gear down (FLCS)
    flapNotches: [0, 1], flapMaxDeg: 10, flapTime: 3,
    flapEffect: { cl: 0.08, stall: 0, cm: 0.01, cd: 0.006 },
    // split drag rudders opened symmetrically = speedbrake (drag only, on the virtual yaw surface)
    speedbrake: { cd: 0.5, liftDump: 0, cm: 0, time: 2.0 },
    gearTransit: 9, gearRetractRise: 1.0,
    gearCdA: 3.5, doorCdA: 2.0, gearDragPos: [0, -2.4, -2],
    stabTrim: 0,
    mach: { mcr: 0.84, tuck: 0, stall: 3, wave: { mdd: 0.88, mPeak: 1.05, peak: 0.03, sup: 0.7 } },
    downwashAR: 5.7,
    munk: [60, 30],
    ref: { area: 478, chord: 12, span: 52.4 },
    rateDamp: [-3, -0.25, -0.1],
    groundEffect: { h: 2.6, span: 40 },
    steer: { deg: 50, v0: 4, v1: 30 },
    vSpeeds: { vs: 115, vref: 140, vr: 140, vlo: 230, vle: 230, vmo: 520, mmo: 0.95 },
    restHeight: 3.19,
    pilotEye: [-0.55, 0.95, -5.55], // left seat (pilot); the mission commander sits on the right
    surfaces: [
      // [0] and [2] = inner wing (centre body + inboard wing, fm.alpha). Big reflexed flying wing: cm0 ~ 0.
      { name: 'wingLI', part: 'leftWingInner', pos: [-6.5, -0.2, -1.3], side: -1, area: 140, chord: 13, AR: 5.7, cl0: 0.05, cm0: 0.0, cd0: 0.0055, stall: 15, incidence: 0, dihedral: 0, sweep: 33 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-17, -0.1, 2.8], side: -1, area: 75, chord: 6, AR: 5.7, cl0: 0.05, cm0: 0.0, cd0: 0.0055, stall: 17, incidence: 0, dihedral: 2, sweep: 33 },
      { name: 'wingRI', part: 'rightWingInner', pos: [6.5, -0.2, -1.3], side: 1, area: 140, chord: 13, AR: 5.7, cl0: 0.05, cm0: 0.0, cd0: 0.0055, stall: 15, incidence: 0, dihedral: 0, sweep: 33 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [17, -0.1, 2.8], side: 1, area: 75, chord: 6, AR: 5.7, cl0: 0.05, cm0: 0.0, cd0: 0.0055, stall: 17, incidence: 0, dihedral: 2, sweep: 33 },
      // outboard elevons (middle + outer per side): pitch + roll
      { name: 'elevonLO', part: 'leftWingOuter', pos: [-18.8, 0, 8.3], side: 0, area: 18, chord: 3, AR: 5.7, cl0: 0, cm0: 0, cd0: 0.005, stall: 18, incidence: 0, sweep: 33, elevator: 1.9, aileron: 2.4 },
      { name: 'elevonRO', part: 'rightWingOuter', pos: [18.8, 0, 8.3], side: 0, area: 18, chord: 3, AR: 5.7, cl0: 0, cm0: 0, cd0: 0.005, stall: 18, incidence: 0, sweep: 33, elevator: 1.9, aileron: -2.4 },
      // inboard elevons
      { name: 'elevonLI', part: 'leftWingInner', pos: [-9.5, 0, 6.8], side: 0, area: 14, chord: 2.5, AR: 5.7, cl0: 0, cm0: 0, cd0: 0.005, stall: 18, incidence: 0, sweep: 33, elevator: 1.9, aileron: 0.6 },
      { name: 'elevonRI', part: 'rightWingInner', pos: [9.5, 0, 6.8], side: 0, area: 14, chord: 2.5, AR: 5.7, cl0: 0, cm0: 0, cd0: 0.005, stall: 18, incidence: 0, sweep: 33, elevator: 1.9, aileron: -0.6 },
      // centre gust load alleviation surface ("beaver tail")
      { name: 'glas', part: 'hstab', pos: [0, 0, 10.4], side: 0, area: 6, chord: 2, AR: 3, cl0: 0, cm0: 0, cd0: 0.005, stall: 20, incidence: 0, sweep: 0, elevator: 1.6 },
      // no fin: the body's side area + the split drag rudders (yaw by differential drag) lumped into one small
      // vertical surface; the speedbrake (both rudders split) adds drag here
      { name: 'vstab', part: 'vstab', pos: [0, 0.6, 7.5], side: 0, vertical: true, area: 9, chord: 6, AR: 0.6, cl0: 0, cm0: 0, cd0: 0.004, stall: 25, incidence: 0, sweep: 45, rudder: 1.4, spoiler: true },
    ],
    fuselageCdA: [30, 90, 1.3],
    fuselagePos: [0, 0, -1],
    gear: [
      { name: 'nose', pos: [0, -3.34, -8.5], k: 600000, c: 60000, steer: true, radius: 0.45, wheelI: 4,
        oleo: { tireK: 6e6, preload: 70000, stroke: 0.4, gamma: 1.3, cc: [45000, 60000], cr: [100000, 50000], kBottom: 2e7 },
        limit: [1.2e6, 1.8e6], rise: 0.2, fStatic: 113000, stub: [0, -1.6, -8.5] },
      { name: 'left', pos: [-6.05, -3.32, 0.93], k: 4e6, c: 3e5, brake: true, radius: 0.5, wheelI: 40, brakeTorque: 120000,
        oleo: { tireK: 2e7, preload: 320000, stroke: 0.45, gamma: 1.3, cc: [180000, 250000], cr: [400000, 200000], kBottom: 8e7 },
        limit: [3.2e6, 4.8e6], rise: 0.25, fStatic: 507000, stub: [-6.05, -1.5, 0.93] },
      { name: 'right', pos: [6.05, -3.32, 0.93], k: 4e6, c: 3e5, brake: true, radius: 0.5, wheelI: 40, brakeTorque: 120000,
        oleo: { tireK: 2e7, preload: 320000, stroke: 0.45, gamma: 1.3, cc: [180000, 250000], cr: [400000, 200000], kBottom: 8e7 },
        limit: [3.2e6, 4.8e6], rise: 0.25, fStatic: 507000, stub: [6.05, -1.5, 0.93] },
    ],
    tireFnMax: 8e6,
    fuselageCap: [2.5e7, 1.2e9],
    fireImpact: 1.5e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0], // half-wing lift / half weight: +2.5 / -1 g design, 150 % ultimate
    parts: {
      leftWingInner: { mass: 5000, pivot: [-3, -0.3, 0], centroid: [-7, -0.2, 1], bounds: [[-13, -1.2, le(13)], [-3, 0.8, 10.8]], cap: 2e6, fcap: 4e7, child: 'leftWingOuter' },
      leftWingOuter: { mass: 3000, pivot: [-13, -0.2, 2], centroid: [-19, -0.1, 4], bounds: [[-26.2, -0.6, le(13)], [-13, 0.5, 11]], cap: 1e6, fcap: 2e7 },
      rightWingInner: { mass: 5000, pivot: [3, -0.3, 0], centroid: [7, -0.2, 1], bounds: [[3, -1.2, le(13)], [13, 0.8, 10.8]], cap: 2e6, fcap: 4e7, child: 'rightWingOuter' },
      rightWingOuter: { mass: 3000, pivot: [13, -0.2, 2], centroid: [19, -0.1, 4], bounds: [[13, -0.6, le(13)], [26.2, 0.5, 11]], cap: 1e6, fcap: 2e7 },
      hstab: { mass: 300, pivot: [0, 0, 9.4], centroid: [0, 0, 10.2], bounds: [[-2.5, -0.3, 9.4], [2.5, 0.3, 11]], cap: 3e5, fcap: 5e6 },
      vstab: { mass: 100, pivot: [0, 0.4, 7], centroid: [0, 0.6, 7.5], bounds: [[-0.1, 0.2, 7], [0.1, 1, 8]], cap: 1e9, fcap: 1e12 },
    },
    hull: [
      ['noseTip', 0, -0.3, -9.7, 'fuselage', 0.6], ['noseChin', 0, -1.2, -8.8, 'fuselage', 0.6],
      ['bellyF', 0, -1.5, -5.5, 'fuselage', 0.15], ['bellyM', 0, -1.55, -0.5, 'fuselage', 0.1], ['bellyA', 0, -1.2, 5, 'fuselage', 0.1],
      ['tailCentre', 0, -0.1, 10.8, 'fuselage', 0.2],
      ['canopy', 0, 1.3, -5.5, 'fuselage', 0.3], ['spine', 0, 2.1, -1.5, 'fuselage', 0.3], ['spineA', 0, 1.2, 4, 'fuselage', 0.2],
      ['noseStub', 0, -1.6, -8.5, 'noseGear', 1.0],
      ...mirror([
        ['bellyL', -4, -1.4, -1, 'fuselage', 0.1], ['nacelleL', -5.2, 1.7, -1.5, 'fuselage', 0.3], ['exhaustL', -5, 0.2, 5, 'fuselage', 0.2],
        ['wingLRoot', -8, -0.9, le(8), 'leftWingInner', 0.3], ['wingLMid', -13, -0.5, le(13) + 1, 'leftWingInner', 0.3],
        ['wingLTEin', -7, -0.4, 9.2, 'leftWingInner', 0.2], ['wingLTEnotch', -11, -0.3, 4.6, 'leftWingInner', 0.2],
        ['wingLOuterLE', -20, -0.3, le(20) + 0.5, 'leftWingOuter', 0.4], ['tipL', -26, -0.1, 10.3, 'leftWingOuter', 0.5],
        ['tipLF', -25.5, -0.1, le(25.5) + 0.3, 'leftWingOuter', 0.5], ['wingLTEout', -19, -0.2, 8.2, 'leftWingOuter', 0.3],
        ['leftStub', -6.05, -1.5, 0.93, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.5, -7, 10, 0.8, 20, 0.5, 0.02, 'fuselage'],
      ['body', 0, -0.2, -1, 120, 1.2, 120, 0.6, 0.008, 'fuselage'],
      ['bodyA', 0, -0.2, 5, 60, 0.9, 60, 0.3, 0.008, 'fuselage'],
      ...mirror([
        ['wingLI', -9, -0.3, 2, 40, 0.5, 120, 0.3, 0.004, 'leftWingInner'],
        ['wingLO', -19, -0.2, 5, 15, 0.3, 70, 0.2, 0.004, 'leftWingOuter'],
      ]),
    ],
    // no tail hook / launch bar: the B-2 cannot use the carrier
  };
})();
