// Boeing 777F (777-200F freighter) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.B77F. Civil page wide-body freighter, same systems as the 777-9 (sim/systems/jet/JetSystems.js).
//
// Real aircraft (777-F / GE90-110B1): 2 x 489 kN (110,100 lbf) take-off thrust, MTOW 347,815 kg, MLW 260,816 kg,
// OEW ~ 144,400 kg, max structural payload ~ 102 t, fuel 181,283 L (~ 145.5 t), wing 436.8 m^2, span 64.8 m (raked
// tips, AR ~ 9.6), 1/4-chord sweep 31.6 deg, length 63.7 m, height 18.6 m. Flaps UP-1-5-15-20-25-30, slats, 7 spoilers
// per wing. Cruise M0.84 at FL350 (Mmo 0.87, ceiling 43,100 ft); Vref30 ~ 150 kt at typical landing weight; take-off
// field length at MTOW ~ 2,830 m.
//
// Geometry from the visual model (FlightGear 777-200F by Franck VMD, GPL-2.0, assets/models/b77f.glb, real size):
// FG frame x aft, y right, z up (m). Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG (~ 27 % MAC):
//   body = (fy, fz - CGZ, fx - CGX)       CG at FG x 4.8, z -0.8
// Nose tip x -25.38, tail cone x 39.08; mains = 6-wheel bogies, middle axle x 7.0, y +-5.62, tyre bottom z -5.70 (same
// gear as the 777-9 model); nose (2 wheels) x -19.17, z -5.62 (wheelbase 26.2 m -> ~ 8 % nose load). GE90 fans x -4.0,
// y +-9.89, z -2.89.
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 4.8, CGZ = -0.8;
  const B = (x, y, z) => [+y.toFixed(3), +(z - CGZ).toFixed(3), +(x - CGX).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, f, part, dig) => [name, ...B(...f), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];

  FS.B77F = {
    name: 'Boeing 777F',
    jet: true,
    airliner: true,
    heavy: true,
    freighter: true,
    // reference mass: OEW 144.4 t + 70 t cargo + 50 t fuel (a 5-6 h sector; MTOW 347.8 t needs ~ 2,800 m)
    mass: 265000,
    emptyMass: 144400, mtow: 347815, mlw: 260816, maxFuel: 145500, fuelRef: 50000, payload: 70600,
    inertia: [2.9e7, 5.3e7, 2.7e7], // pitch, yaw, roll (kg m^2)
    // GE90-110B1 under the wing: thrust line ~ 2.1 m below the CG -> power up pitches the nose up a little
    engines: [
      { name: 'left', pos: B(-2.2, -9.89, -2.89), maxThrust: 489000, ffScale: 16.5 },
      { name: 'right', pos: B(-2.2, 9.89, -2.89), maxThrust: 489000, ffScale: 16.5 },
    ],
    maxRPM: 2500,
    flapNotches: [0, 1 / 30, 5 / 30, 15 / 30, 20 / 30, 25 / 30, 1],
    flapNames: ['UP', '1', '5', '15', '20', '25', '30'],
    flapMaxDeg: 30,
    flapTime: 40,
    flapEffect: { cl: 0.6, stall: -3.0, cm: 0.1, cd: 0.065, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.2 },
    gearTransit: 10,
    gearRetractRise: 1.6,
    gearCdA: 7, doorCdA: 1.4, gearDragPos: [0, -4.0, 0],
    stabTrim: 4.5,
    mach: { mcr: 0.84, tuck: 0.02, stall: 5 },
    downwashAR: 9.6,
    munk: [520, 470],
    ref: { area: 436.8, chord: 7.9, span: 64.8 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 5.5, span: 60, tail: 0.35 },
    steer: { deg: 70, v0: 3, v1: 30 },
    vSpeeds: { vs0: 112, vs: 140, vref: 150, vapp: 155, v1: 155, vr: 160, v2: 170, vmca: 115, vy: 290, vmo: 330, mmo: 0.87, vle: 270, vlo: 270, vfe: [235, 215, 170] },
    approachTune: { flareAgl: 20, locK: [0.03, 0.035], vs: { kp: 0.004, ki: 0.0015, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(50 + h * 24) }, // assistant's flare (sim/ui/autopilot.js)
    approachFlaps: { loc: 5 / 30, gs: 20 / 30, final: 1 },
    approachIas: { direct: 220, loc: 190, gs: 165 },
    startTrim: { takeoff: -0.1, approach: 0.08, cruise: -0.03 },
    takeoffFlap: 15 / 30,
    restHeight: 4.69,
    // captain's eye (FG 777-200F view 0: x -22.70, 0.57 m left, 0.8 m up); b779Cockpit.js sets it from the deck
    pilotEye: B(-22.7, -0.57, 0.8),
    modelFrame: { cgx: CGX, cgz: CGZ },
    minRunway: 2400,
    cruise: { mach: 0.84, altFt: 35000 },
    surfaces: [
      // inner wing panels: side of body 3.1 m .. 16.6 m (flaps, flaperon, spoilers); outer to the raked tip 32.4 m
      { name: 'wingLI', part: 'leftWingInner', pos: B(1.5, -9.8, -0.85), side: -1, area: 140, chord: 10.4, AR: 9.6, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15, incidence: 1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(9.3, -23.5, 1.1), side: -1, area: 78.4, chord: 4.9, AR: 9.6, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true, aileron: 0.55 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(1.5, 9.8, -0.85), side: 1, area: 140, chord: 10.4, AR: 9.6, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15, incidence: 1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(9.3, 23.5, 1.1), side: 1, area: 78.4, chord: 4.9, AR: 9.6, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true, aileron: -0.55 },
      { name: 'hstab', part: 'hstab', pos: B(33.4, 0, 1.6), side: 0, area: 101, chord: 6.0, AR: 4.6, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: 0.3, sweep: 35, elevator: 0.6, downwash: 0.72 },
      { name: 'vstab', part: 'vstab', pos: B(32.2, 0, 7.4), side: 0, vertical: true, area: 53, chord: 7.6, AR: 1.9, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 38, rudder: 0.55 },
    ],
    fuselageCdA: [52, 58, 4.6], // side, vertical, frontal (frontal includes the two 3.4 m GE90 nacelles)
    fuselagePos: [0, 0.6, 0],
    gear: [
      { name: 'nose', pos: B(-19.17, 0, -5.62), k: 2.4e6, c: 1.1e5, steer: true, radius: 0.55, wheelI: 12,
        oleo: { tireK: 2.4e6, preload: 110000, stroke: 0.42, gamma: 1.3, cc: [40000, 80000], cr: [110000, 65000], kBottom: 2e7 },
        limit: [1.4e6, 2.1e6], rise: 0.25, fStatic: 210000, stub: B(-19.2, 0, -2.4) },
      { name: 'left', pos: B(7.0, -5.62, -5.7), k: 3.0e7, c: 9e5, brake: true, radius: 0.66, wheelI: 300, brakeTorque: 4.5e5,
        oleo: { tireK: 3.0e7, preload: 7.0e5, stroke: 0.5, gamma: 1.3, cc: [260000, 520000], cr: [760000, 420000], kBottom: 2.5e8 },
        limit: [8.0e6, 1.15e7], rise: 0.3, fStatic: 1.2e6, stub: B(7.0, -5.0, -1.6) },
      { name: 'right', pos: B(7.0, 5.62, -5.7), k: 3.0e7, c: 9e5, brake: true, radius: 0.66, wheelI: 300, brakeTorque: 4.5e5,
        oleo: { tireK: 3.0e7, preload: 7.0e5, stroke: 0.5, gamma: 1.3, cc: [260000, 520000], cr: [760000, 420000], kBottom: 2.5e8 },
        limit: [8.0e6, 1.15e7], rise: 0.3, fStatic: 1.2e6, stub: B(7.0, 5.0, -1.6) },
    ],
    tireFnMax: 2.2e7,
    fuselageCap: [5e7, 2.5e9],
    fireImpact: 3e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 15000, pivot: B(2.6, -3.1, -1.5), centroid: B(3.1, -9.5, -0.8), bounds: box(B(-7.4, -3.1, -3), B(13.6, -16.6, 1.5)), cap: 6e6, fcap: 1e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 7500, pivot: B(6.6, -16.6, 0.3), centroid: B(10.6, -23.5, 1.2), bounds: box(B(1.6, -16.6, -0.6), B(19.5, -32.6, 2.6)), cap: 2.5e6, fcap: 5e7 },
      rightWingInner: { mass: 15000, pivot: B(2.6, 3.1, -1.5), centroid: B(3.1, 9.5, -0.8), bounds: box(B(-7.4, 3.1, -3), B(13.6, 16.6, 1.5)), cap: 6e6, fcap: 1e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 7500, pivot: B(6.6, 16.6, 0.3), centroid: B(10.6, 23.5, 1.2), bounds: box(B(1.6, 16.6, -0.6), B(19.5, 32.6, 2.6)), cap: 2.5e6, fcap: 5e7 },
      hstab: { mass: 3600, pivot: B(29.5, 0, 1.2), centroid: B(34, 0, 1.6), bounds: box(B(27.9, -10.8, 0.4), B(39.2, 10.8, 2.8)), cap: 1e6, fcap: 1.5e7 },
      vstab: { mass: 3300, pivot: B(25.5, 0, 2.6), centroid: B(32, 0, 7.5), bounds: box(B(24.3, -0.6, 2.4), B(38.1, 0.6, 12.4)), cap: 1e6, fcap: 1.5e7 },
    },
    hull: [
      hp('noseTip', [-25.0, 0, -0.5], 'fuselage', 0.6), hp('noseChin', [-23.6, 0, -2.3], 'fuselage', 0.6),
      hp('bellyF', [-19.5, 0, -3.4], 'fuselage', 0.15), hp('bellyF2', [-10, 0, -3.15], 'fuselage', 0.1),
      hp('bellyM', [-1, 0, -3.45], 'fuselage', 0.1), hp('bellyM2', [8, 0, -3.42], 'fuselage', 0.1), hp('bellyA', [16, 0, -3.5], 'fuselage', 0.1),
      hp('tail1', [22, 0, -2.6], 'fuselage', 0.1), hp('tailSkid', [26.5, 0, -2.05], 'fuselage', 0.15), hp('tailcone', [31, 0, -0.9], 'fuselage', 0.2),
      hp('tailEnd', [38.9, 0, 0.7], 'fuselage', 0.2),
      hp('roofF', [-16, 0, 3.2], 'fuselage', 0.3), hp('roofM', [2, 0, 3.3], 'fuselage', 0.3), hp('roofA', [22, 0, 3.0], 'fuselage', 0.3),
      ['noseStub', ...B(-19.2, 0, -2.4), 'noseGear', 1.0],
      hp('finTip', [37.8, 0, 12.3], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-14, -3.1, 0], 'fuselage', 0.2), hp('sideAL', [16, -3.1, 0], 'fuselage', 0.2),
        hp('bellyFL', [-8, -2.2, -2.6], 'fuselage', 0.15), hp('bellyAL', [15, -2.2, -2.7], 'fuselage', 0.15),
        hp('nacelleLF', [-4.1, -9.89, -5.0], 'leftWingInner', 0.35), hp('nacelleLA', [1.5, -9.89, -4.3], 'leftWingInner', 0.3),
        hp('nacelleLO', [-4.1, -11.6, -2.9], 'leftWingInner', 0.3),
        hp('wingLRootLE', [-3.0, -4.0, -1.6], 'leftWingInner', 0.4), hp('wingLMidLE', [2.6, -16.0, -0.3], 'leftWingInner', 0.4),
        hp('wingLMidTE', [12.6, -16.0, 0.4], 'leftWingInner', 0.2),
        hp('wingLOutLE', [10.0, -26.0, 1.4], 'leftWingOuter', 0.4), hp('wingLOutTE', [14.6, -26.0, 1.4], 'leftWingOuter', 0.2),
        hp('wingTipL', [17.4, -32.3, 1.6], 'leftWingOuter', 0.4),
        hp('hstabL', [38.4, -10.6, 2.5], 'hstab', 0.3),
        ['leftStub', ...B(7.0, -5.0, -1.6), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(-21, 0, 0), 150, 3.0, 40, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(-10, 0, 0), 550, 3.1, 120, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(3, 0, 0), 550, 3.1, 120, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(15, 0, 0), 500, 3.1, 110, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(26, 0, 0.3), 200, 2.5, 60, 0.2, 0.005, 'fuselage'],
      ['hstab', ...B(34, 0, 1.6), 12, 0.3, 90, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(-2.0, -9.89, -2.89), 35, 1.7, 18, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(3.1, -9.5, -0.8), 50, 0.6, 100, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(10.6, -23.5, 1.2), 25, 0.4, 70, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B77F.toBody = (f) => B(f[0], f[1], f[2]);
})();
