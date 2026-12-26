// Beechcraft Baron 58 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.B58.
//
// Real aircraft (1984 on): 2x Continental IO-550-C naturally aspirated flat sixes (300 hp / 224 kW at 2700 rpm),
// 3-blade constant-speed full-feathering propellers, MTOW 2495 kg (5500 lb), empty ~1770 kg, wing 18.5 m^2, span
// 11.53 m, length 9.09 m, height 2.97 m, 194 US gal usable (long-range tanks), electric retractable gear, flaps
// 0 / 15 (approach) / 30. Book: Vs 84 / Vs0 73-75 KIAS, Vr 85, Vx 92, Vy 105, Vyse 101, Vmca 84, climb 1735 fpm (one
// engine 390 fpm), cruise ~200 KTAS, Vno 195, Vne 223, Va 156, Vfe 152 (15 deg) / 122, gear 152, ceiling 20 688 ft.
//
// spec.jet: uses the per-engine thrust branch of the flight model (fm.jetThrust, N); spec.pistonTwin + pistonEngine:
// sim/systems/twin/PistonTwinSystems.js with a naturally aspirated engine; electricGear: gear works on battery power.
// Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG. FlightGear model frame (x aft, y right, z up):
// body = (y, z - cgz, x - cgx).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 3.05, CGZ = 0;
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const wing = (s, S) => [
    { name: `wing${S}I`, part: `${s}WingInner`, pos: [0, 0, 0], side: 0, area: 5.2, chord: 1.95, AR: 7.2, cl0: 0.28, cm0: -0.035, cd0: 0.0085, stall: 8.9, incidence: 2, dihedral: 6, sweep: 2, flap: true },
    { name: `wing${S}O`, part: `${s}WingOuter`, pos: [0, 0, 0], side: 0, area: 4.05, chord: 1.28, AR: 7.2, cl0: 0.28, cm0: -0.035, cd0: 0.0085, stall: 10.3, incidence: 0, dihedral: 6, sweep: 2 },
  ];
  const [li, lo] = wing('left', 'L'), [ri, ro] = wing('right', 'R');
  Object.assign(li, { side: -1, pos: [-1.55, -0.18, 0.0] }); Object.assign(ri, { side: 1, pos: [1.55, -0.18, 0.0] });
  Object.assign(lo, { side: -1, pos: [-4.1, 0.1, 0.03], aileron: 0.42 }); Object.assign(ro, { side: 1, pos: [4.1, 0.1, 0.03], aileron: -0.42 });

  FS.B58 = {
    name: 'Beechcraft Baron 58',
    jet: true, pistonTwin: true, electricGear: true,
    pistonEngine: { na: true, hp: 300, rpmMax: 2700, mapMax: 29.6, ffMax: 168, mapIdle: 10.8 },
    minRunway: 600, // m (book: 700 m take-off over 50 ft, 760 m landing over 50 ft)
    mass: 2280, emptyMass: 1770, mtow: 2495, mlw: 2449, maxFuel: 528, fuelRef: 330, // 330 kg = 121 US gal
    inertia: [4300, 10800, 7400], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-1.631, 0.14, -1.77], maxThrust: 5000 },
      { name: 'right', pos: [1.632, 0.14, -1.77], maxThrust: 5000 },
    ],
    propDiameter: 1.93,
    maxRPM: 2700,
    flapNotches: [0, 0.5, 1], // 0, 15 (approach), 30 degrees
    flapMaxDeg: 30, flapTime: 5, takeoffFlap: 0, flapHornAt: 0.7,
    approachFlaps: { loc: 0.5, gs: 0.5, final: 1 },
    approachIas: { direct: 135, loc: 120, gs: 100 },
    approachTune: { flareAgl: 13, brakeBelow: 75, brake: 0.55, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(40 + h * 26) }, // sim/ui/autopilot.js
    flapEffect: { cl: 0.84, stall: 1.2, cm: 0.21, cd: 0.075, curve: true },
    stallWarnMargin: 1.2,
    gearTransit: 5, gearRetractRise: 0.45,
    gearCdA: 0.27, doorCdA: 0.05, gearDragPos: [0, -0.7, -0.2],
    cowlCdA: 0.035,
    stabTrim: 5.5, trimTabs: [0.25, 0.5],
    mach: { mcr: 0.62, tuck: 0.02, stall: 3 },
    downwashAR: 7.2,
    munk: [3.6, 4.0],
    ref: { area: 18.5, chord: 1.6, span: 11.53 },
    rateDamp: [-4, -0.04, 0],
    groundEffect: { h: 0.9, span: 11.53, tail: 0.35 },
    steer: { deg: 18, v0: 4, v1: 32 },
    vSpeeds: { vs0: 74, vs: 84, vref: 95, vapp: 100, v1: 85, vr: 85, v2: 100, vmca: 84, vy: 105, vyse: 101, vx: 92, vno: 195, vmo: 223, mmo: 0.6, vle: 152, vlo: 152, vfe: [152, 152, 122], va: 156 },
    startTrim: { takeoff: 0.15, approach: 0.1, cruise: 0 },
    restHeight: 1.03,
    pilotEye: [-0.24, 0.60, 0.42], air: { alt: 8000, ias: 165 },
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      li, lo, ri, ro,
      { name: 'hstab', part: 'hstab', pos: [0, 0.34, 4.45], side: 0, area: 4.45, chord: 0.95, AR: 5.3, cl0: 0, cm0: 0, cd0: 0.0085, stall: 16, incidence: -0.8, sweep: 8, elevator: 0.55, downwash: 0.6 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.05, 4.75], side: 0, vertical: true, area: 2.35, chord: 1.3, AR: 1.6, cl0: 0, cm0: 0, cd0: 0.0085, stall: 21, incidence: 0, sweep: 35, rudder: 0.55 },
    ],
    // fuselage + two nacelles + cooling + interference (side, vertical, frontal CdA, m^2)
    fuselageCdA: [3.2, 3.6, 0.205],
    fuselagePos: [0, 0.05, 0.1],
    // tyre bottom with the strut extended (the model's own pose); mains 6.50-8, nose 5.00-5
    gear: [
      { name: 'nose', pos: [0, -1.075, -2.328], k: 42000, c: 3800, steer: true, radius: 0.144, wheelI: 0.06,
        oleo: { tireK: 1.8e5, preload: 1300, stroke: 0.15, gamma: 1.3, cc: [1500, 2500], cr: [4200, 2500], kBottom: 8e5 },
        limit: [23000, 35000], rise: 0.08, fStatic: 3000, stub: [0, -0.5, -2.2] },
      { name: 'left', pos: [-1.456, -1.093, 0.319], k: 90000, c: 7500, brake: true, radius: 0.215, wheelI: 0.35, brakeTorque: 1000,
        oleo: { tireK: 3.3e5, preload: 4100, stroke: 0.15, gamma: 1.3, cc: [2900, 5300], cr: [7800, 4500], kBottom: 2e6 },
        limit: [57000, 86000], rise: 0.1, fStatic: 9800, stub: [-1.5, -0.45, 0.32] },
      { name: 'right', pos: [1.456, -1.093, 0.319], k: 90000, c: 7500, brake: true, radius: 0.215, wheelI: 0.35, brakeTorque: 1000,
        oleo: { tireK: 3.3e5, preload: 4100, stroke: 0.15, gamma: 1.3, cc: [2900, 5300], cr: [7800, 4500], kBottom: 2e6 },
        limit: [57000, 86000], rise: 0.1, fStatic: 9800, stub: [1.5, -0.45, 0.32] },
    ],
    tireFnMax: 1.8e5,
    fuselageCap: [3.5e5, 1.8e7],
    fireImpact: 3e5,
    wingLoad: [4.2, -1.9, 5.9, -2.6],
    parts: {
      leftWingInner: { mass: 160, pivot: [-0.55, -0.35, 0.2], centroid: [-1.55, -0.25, 0.3], bounds: [[-2.6, -0.45, -0.75], [-0.5, 0.05, 1.6]], cap: 18000, fcap: 3.1e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 65, pivot: [-2.6, -0.1, 0.2], centroid: [-4.1, 0.1, 0.25], bounds: [[-5.76, -0.15, -0.5], [-2.6, 0.4, 1.2]], cap: 8300, fcap: 1.5e5 },
      rightWingInner: { mass: 160, pivot: [0.55, -0.35, 0.2], centroid: [1.55, -0.25, 0.3], bounds: [[0.5, -0.45, -0.75], [2.6, 0.05, 1.6]], cap: 18000, fcap: 3.1e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 65, pivot: [2.6, -0.1, 0.2], centroid: [4.1, 0.1, 0.25], bounds: [[2.6, -0.15, -0.5], [5.76, 0.4, 1.2]], cap: 8300, fcap: 1.5e5 },
      hstab: { mass: 28, pivot: [0, 0.34, 4.2], centroid: [0, 0.34, 4.8], bounds: [[-2.43, 0.25, 4.0], [2.43, 0.42, 5.35]], cap: 5400, fcap: 8e4 },
      vstab: { mass: 24, pivot: [0, 0.5, 4.3], centroid: [0, 1.15, 5.0], bounds: [[-0.1, 0.45, 2.9], [0.1, 1.95, 6.15]], cap: 5600, fcap: 9e4 },
    },
    hull: [
      ['noseTip', 0, -0.05, -2.94, 'fuselage', 0.6], ['noseChin', 0, -0.34, -2.2, 'fuselage', 0.5],
      ['bellyF', 0, -0.42, -1.0, 'fuselage', 0.15], ['bellyM', 0, -0.42, 0.5, 'fuselage', 0.1], ['bellyA', 0, -0.35, 1.8, 'fuselage', 0.1],
      ['tailcone1', 0, -0.12, 3.4, 'fuselage', 0.15], ['tailSkid', 0, 0.08, 4.8, 'fuselage', 0.2], ['tailEnd', 0, 0.3, 6.1, 'fuselage', 0.2],
      ['roofF', 0, 0.9, 0.3, 'fuselage', 0.3], ['roofA', 0, 0.8, 2.0, 'fuselage', 0.3],
      ['noseStub', 0, -0.5, -2.2, 'noseGear', 1.0],
      ...mirror([
        ['sideFL', -0.52, 0.1, -0.3, 'fuselage', 0.2], ['sideAL', -0.5, 0.1, 1.8, 'fuselage', 0.2],
        ['nacelleL', -1.631, -0.2, -1.4, 'leftWingInner', 0.4], ['nacelleLA', -1.631, -0.32, 0.0, 'leftWingInner', 0.3],
        ['propTipL', -1.631, -0.82, -1.79, 'leftWingInner', 0.8],
        ['wingLTE', -2.4, -0.1, 1.55, 'leftWingInner', 0.2],
        ['tipLF', -5.65, 0.3, -0.3, 'leftWingOuter', 0.4], ['tipLA', -5.65, 0.25, 0.9, 'leftWingOuter', 0.3],
        ['hstabL', -2.4, 0.34, 4.9, 'hstab', 0.3], ['leftStub', -1.5, -0.45, 0.32, 'leftGear', 0.5],
      ]),
      ['finTip', 0, 1.92, 5.3, 'vstab', 0.5],
    ],
    floats: [
      ['nose', 0, 0.0, -2.0, 1.0, 0.35, 1.0, 0.35, 0.02, 'fuselage'],
      ['cabinF', 0, 0.2, 0.0, 2.6, 0.6, 2.2, 0.2, 0.02, 'fuselage'],
      ['cabinA', 0, 0.2, 1.6, 2.2, 0.55, 2.0, 0.1, 0.02, 'fuselage'],
      ['aft', 0, 0.2, 3.2, 0.8, 0.4, 1.2, 0.06, 0.02, 'fuselage'],
      ['tailcone', 0, 0.3, 4.6, 0.25, 0.25, 0.6, 0.04, 0.02, 'fuselage'],
      ...mirror([
        ['nacelleL', -1.631, 0.05, -0.8, 0.55, 0.3, 1.1, 0.3, 0.03, 'leftWingInner'],
        ['wingLI', -1.6, -0.2, 0.3, 0.7, 0.12, 4.6, 0.12, 0.006, 'leftWingInner'],
        ['wingLO', -4.1, 0.1, 0.3, 0.32, 0.08, 3.6, 0.1, 0.006, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B58.toBody = (m) => [m[1], m[2] - CGZ, m[0] - CGX];
})();
