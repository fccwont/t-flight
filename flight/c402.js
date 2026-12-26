// Cessna 402C (Businessliner / Utililiner) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load
// after fdm.js: gives window.FS.C402.
//
// Real aircraft: 2x Continental TSIO-520-VB turbocharged flat sixes (325 hp / 242 kW each to 16,000 ft), McCauley
// 3-blade constant-speed full-feathering propellers, MTOW 3107 kg (6850 lb), empty ~1870 kg, wing 20.98 m^2, span
// 13.45 m ("wet" bonded wing without tip tanks), length 11.09 m, 206 US gal usable, hydraulic retractable gear,
// flaps 0 / 15 / 30 / 45. Book: Vs 80 / Vs0 68 KCAS, Vr ~85, Vy 109, Vyse 104, Vmca 80, climb 1450 fpm (one engine
// ~300 fpm), 75 % cruise ~195-210 KTAS, Vne 231 KCAS.
//
// spec.jet: uses the per-engine thrust branch of the flight model (fm.jetThrust, N); spec.pistonTwin: the engines are
// sim/systems/twin/PistonTwinSystems.js (piston engine + constant-speed propeller), not turbofans.
// Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG. FlightGear model frame (x aft, y right, z up):
// body = (y, z - cgz, x - cgx).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -1.70, CGZ = -0.45;
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const wing = (s, S) => [
    { name: `wing${S}I`, part: `${s}WingInner`, pos: [0, 0, 0], side: 0, area: 6.05, chord: 1.85, AR: 8.2, cl0: 0.3, cm0: -0.035, cd0: 0.0085, stall: 12.5, incidence: 1.6, dihedral: 5, sweep: 1, flap: true },
    { name: `wing${S}O`, part: `${s}WingOuter`, pos: [0, 0, 0], side: 0, area: 4.44, chord: 1.32, AR: 8.2, cl0: 0.3, cm0: -0.035, cd0: 0.0085, stall: 13.5, incidence: 0, dihedral: 5, sweep: 2 },
  ];
  const [li, lo] = wing('left', 'L'), [ri, ro] = wing('right', 'R');
  Object.assign(li, { side: -1, pos: [-1.95, -0.33, 0.0] }); Object.assign(ri, { side: 1, pos: [1.95, -0.33, 0.0] });
  Object.assign(lo, { side: -1, pos: [-5.0, -0.12, 0.05], aileron: 0.42 }); Object.assign(ro, { side: 1, pos: [5.0, -0.12, 0.05], aileron: -0.42 });

  FS.C402 = {
    name: 'Cessna 402C',
    jet: true, pistonTwin: true,
    minRunway: 700, // m (book: 700 m take-off over 50 ft, 760 m landing)
    mass: 2850, emptyMass: 1870, mtow: 3107, mlw: 3107, maxFuel: 560, fuelRef: 380, // 380 kg = 140 US gal
    inertia: [7600, 19500, 13200], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-2.42, -0.09, -1.54], maxThrust: 5600 },
      { name: 'right', pos: [2.42, -0.09, -1.54], maxThrust: 5600 },
    ],
    propDiameter: 1.94,
    maxRPM: 2700,
    flapNotches: [0, 1 / 3, 2 / 3, 1], // 0, 15, 30, 45 degrees
    flapMaxDeg: 45, flapTime: 7, takeoffFlap: 0, flapHornAt: 0.4,
    approachFlaps: { loc: 1 / 3, gs: 2 / 3, final: 1 },
    approachIas: { direct: 140, loc: 120, gs: 105 },
    approachTune: { flareAgl: 13, brakeBelow: 75, brake: 0.55, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(40 + h * 26) }, // sim/ui/autopilot.js
    flapEffect: { cl: 1.12, stall: 1.6, cm: 0.41, cd: 0.085, curve: true },
    stallWarnMargin: 3,
    gearTransit: 6, gearRetractRise: 0.5,
    gearCdA: 0.30, doorCdA: 0.08, gearDragPos: [0, -0.9, -0.2],
    stabTrim: 5.5,
    mach: { mcr: 0.62, tuck: 0.02, stall: 3 },
    downwashAR: 8.2,
    munk: [5.0, 5.5],
    ref: { area: 20.98, chord: 1.62, span: 13.45 },
    rateDamp: [-5, -0.04, 0],
    groundEffect: { h: 1.0, span: 13.45, tail: 0.35 },
    steer: { deg: 18, v0: 4, v1: 32 },
    vSpeeds: { vs0: 68, vs: 80, vref: 95, vapp: 105, v1: 85, vr: 85, v2: 95, vmca: 80, vy: 109, vyse: 104, vx: 87, vmo: 231, mmo: 0.6, vle: 180, vlo: 180, vfe: [180, 149, 149], va: 150 },
    startTrim: { takeoff: 0.15, approach: 0.1, cruise: 0 },
    restHeight: 1.247,
    pilotEye: [-0.33, 0.66, -0.20],
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      li, lo, ri, ro,
      { name: 'hstab', part: 'hstab', pos: [0, 0.33, 5.3], side: 0, area: 5.64, chord: 1.1, AR: 4.9, cl0: 0, cm0: 0, cd0: 0.0085, stall: 16, incidence: -1.2, sweep: 8, elevator: 0.55, downwash: 0.6 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.25, 5.35], side: 0, vertical: true, area: 3.7, chord: 1.6, AR: 1.7, cl0: 0, cm0: 0, cd0: 0.0085, stall: 21, incidence: 0, sweep: 30, rudder: 0.55 },
    ],
    // fuselage + two nacelles + cooling + interference (side, vertical, frontal CdA, m^2)
    fuselageCdA: [4.2, 4.5, 0.295],
    fuselagePos: [0, -0.02, 0.1],
    // tyre bottom with the strut extended (the model's own pose); mains 6.50-10, nose 6.00-6
    gear: [
      { name: 'nose', pos: [0, -1.35, -2.70], k: 50000, c: 4500, steer: true, radius: 0.24, wheelI: 0.2,
        oleo: { tireK: 2.2e5, preload: 1700, stroke: 0.18, gamma: 1.3, cc: [1800, 3000], cr: [5000, 3000], kBottom: 1e6 },
        limit: [28000, 42000], rise: 0.08, fStatic: 3900, stub: [0, -0.55, -2.6] },
      { name: 'left', pos: [-2.40, -1.35, 0.44], k: 110000, c: 9000, brake: true, radius: 0.295, wheelI: 0.7, brakeTorque: 1650,
        oleo: { tireK: 4e5, preload: 4900, stroke: 0.17, gamma: 1.3, cc: [3500, 6500], cr: [9500, 5500], kBottom: 2.4e6 },
        limit: [70000, 105000], rise: 0.1, fStatic: 12000, stub: [-2.35, -0.55, 0.44] },
      { name: 'right', pos: [2.40, -1.35, 0.44], k: 110000, c: 9000, brake: true, radius: 0.295, wheelI: 0.7, brakeTorque: 1650,
        oleo: { tireK: 4e5, preload: 4900, stroke: 0.17, gamma: 1.3, cc: [3500, 6500], cr: [9500, 5500], kBottom: 2.4e6 },
        limit: [70000, 105000], rise: 0.1, fStatic: 12000, stub: [2.35, -0.55, 0.44] },
    ],
    tireFnMax: 2.2e5,
    fuselageCap: [4.2e5, 2.2e7],
    fireImpact: 3.6e5,
    wingLoad: [4.2, -1.9, 5.9, -2.6],
    parts: {
      leftWingInner: { mass: 190, pivot: [-0.8, -0.5, 0.2], centroid: [-1.95, -0.4, 0.3], bounds: [[-3.4, -0.6, -0.6], [-0.75, -0.1, 1.5]], cap: 21000, fcap: 3.6e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 80, pivot: [-3.4, -0.3, 0.2], centroid: [-5.0, -0.18, 0.25], bounds: [[-6.72, -0.4, -0.5], [-3.4, 0.1, 1.2]], cap: 9500, fcap: 1.7e5 },
      rightWingInner: { mass: 190, pivot: [0.8, -0.5, 0.2], centroid: [1.95, -0.4, 0.3], bounds: [[0.75, -0.6, -0.6], [3.4, -0.1, 1.5]], cap: 21000, fcap: 3.6e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 80, pivot: [3.4, -0.3, 0.2], centroid: [5.0, -0.18, 0.25], bounds: [[3.4, -0.4, -0.5], [6.72, 0.1, 1.2]], cap: 9500, fcap: 1.7e5 },
      hstab: { mass: 34, pivot: [0, 0.33, 5.0], centroid: [0, 0.33, 5.6], bounds: [[-2.65, 0.25, 4.85], [2.65, 0.42, 6.4]], cap: 6000, fcap: 9e4 },
      vstab: { mass: 32, pivot: [0, 0.55, 5.0], centroid: [0, 1.3, 5.7], bounds: [[-0.1, 0.5, 4.0], [0.1, 2.28, 7.2]], cap: 6500, fcap: 1e5 },
    },
    hull: [
      ['noseTip', 0, -0.35, -3.82, 'fuselage', 0.6], ['noseChin', 0, -0.58, -3.0, 'fuselage', 0.5],
      ['bellyF', 0, -0.62, -1.2, 'fuselage', 0.15], ['bellyM', 0, -0.62, 0.6, 'fuselage', 0.1], ['bellyA', 0, -0.52, 2.2, 'fuselage', 0.1],
      ['tailcone1', 0, -0.25, 3.8, 'fuselage', 0.15], ['tailSkid', 0, 0.0, 5.6, 'fuselage', 0.2], ['tailEnd', 0, 0.3, 7.1, 'fuselage', 0.2],
      ['roofF', 0, 0.9, -0.2, 'fuselage', 0.3], ['roofA', 0, 0.9, 1.8, 'fuselage', 0.3],
      ['noseStub', 0, -0.6, -2.6, 'noseGear', 1.0],
      ...mirror([
        ['sideFL', -0.75, 0.1, -0.5, 'fuselage', 0.2], ['sideAL', -0.7, 0.1, 2.0, 'fuselage', 0.2],
        ['nacelleL', -2.42, -0.45, -1.1, 'leftWingInner', 0.4], ['nacelleLA', -2.42, -0.55, 0.6, 'leftWingInner', 0.3],
        ['propTipL', -2.42, -1.02, -1.54, 'leftWingInner', 0.8],
        ['wingLTE', -3.2, -0.4, 1.2, 'leftWingInner', 0.2],
        ['tipLF', -6.6, -0.12, -0.2, 'leftWingOuter', 0.4], ['tipLA', -6.6, -0.12, 0.8, 'leftWingOuter', 0.3],
        ['hstabL', -2.6, 0.33, 6.0, 'hstab', 0.3], ['leftStub', -2.35, -0.6, 0.44, 'leftGear', 0.5],
      ]),
      ['finTip', 0, 2.25, 6.6, 'vstab', 0.5],
    ],
    floats: [
      ['nose', 0, -0.15, -2.6, 1.1, 0.4, 1.2, 0.35, 0.02, 'fuselage'],
      ['cabinF', 0, 0.1, -0.6, 3.3, 0.7, 2.6, 0.2, 0.02, 'fuselage'],
      ['cabinA', 0, 0.1, 1.4, 3.3, 0.7, 2.6, 0.1, 0.02, 'fuselage'],
      ['aft', 0, 0.2, 3.4, 1.4, 0.5, 1.6, 0.06, 0.02, 'fuselage'],
      ['tailcone', 0, 0.3, 5.0, 0.3, 0.3, 0.8, 0.04, 0.02, 'fuselage'],
      ...mirror([
        ['nacelleL', -2.42, -0.15, -0.5, 0.7, 0.35, 1.3, 0.3, 0.03, 'leftWingInner'],
        ['wingLI', -2.0, -0.35, 0.3, 0.8, 0.12, 5.6, 0.12, 0.006, 'leftWingInner'],
        ['wingLO', -5.0, -0.18, 0.3, 0.35, 0.08, 4.2, 0.1, 0.006, 'leftWingOuter'],
      ]),
    ],
  };
  FS.C402.toBody = (m) => [m[1], m[2] - CGZ, m[0] - CGX];
})();
