// Beechcraft King Air 350 (B300) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.B350.
//
// Real aircraft: 2x Pratt & Whitney Canada PT6A-60A (1050 shp each at 1700 rpm), Hartzell four-blade 105 in propellers,
// MTOW / MLW 6804 kg (15,000 lb), empty ~4300 kg, wing 28.8 m^2, span 17.65 m, length 14.22 m, height 4.37 m, 539 US gal
// usable, flaps UP / APPROACH 14 / DOWN 35 deg. Book: Vs 96 / Vs0 81 KIAS, Vr ~105, Vy 140, Vyse 125, Vmca 94, climb
// 2,730 ft/min (one engine ~800), max cruise ~312 KTAS, Vmo 263 KIAS / Mmo 0.58, ceiling 35,000 ft, Vfe 202 / 158, Vle 184.
// Estimated here: inertias, CG position, strut data, control powers.
//
// spec.jet: uses the per-engine thrust branch of the flight model (fm.jetThrust, N); the engines are
// sim/systems/twin/B350Systems.js (free-turbine engine + constant-speed propeller), not turbofans.
// Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG. FlightGear model frame (x aft, y right, z up):
// body = (y, z - cgz, x - cgx).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -2.25, CGZ = -0.55;
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 2.55, -0.32, 0.0] : [side * 6.5, 0.06, 0.05], area: inner ? 8.3 : 6.1, chord: inner ? 1.95 : 1.36, AR: 10.8,
    cl0: 0.3, cm0: -0.035, cd0: 0.0078, stall: inner ? 11.9 : 13.1, incidence: inner ? 1.4 : -0.4, dihedral: 6, sweep: 2,
    ...(inner ? { flap: true } : { aileron: -side * 0.4 }),
  });
  const mainGear = (name, side) => ({
    name, pos: [side * 2.774, -1.636, 0.42], k: 240000, c: 20000, brake: true, radius: 0.24, wheelI: 1.3, brakeTorque: 3900,
    oleo: { tireK: 8.5e5, preload: 10500, stroke: 0.22, gamma: 1.3, cc: [7600, 14000], cr: [20500, 12000], kBottom: 5e6 },
    limit: [150000, 226000], rise: 0.1, fStatic: 26000, stub: [side * 2.76, -0.75, 0.42],
  });

  FS.B350 = {
    name: 'Beechcraft King Air 350',
    jet: true, twinTurboprop: true,
    minRunway: 900, // m (book: ~1,000 m take-off over 50 ft at MTOW, ~820 m landing over 50 ft)
    mass: 6000, emptyMass: 4300, mtow: 6804, mlw: 6804, maxFuel: 1638, fuelRef: 900, // kg (900 kg = 296 US gal)
    inertia: [44000, 70000, 36000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-2.775, -0.09, -3.2], maxThrust: 14000 },
      { name: 'right', pos: [2.775, -0.09, -3.2], maxThrust: 14000 },
    ],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    propDiameter: 2.667,
    maxRPM: 1700,
    flapNotches: [0, 0.4, 1], // UP, APPROACH 14, DOWN 35 degrees
    flapMaxDeg: 35, flapTime: 11, takeoffFlap: 0, flapHornAt: 0.6,
    approachFlaps: { loc: 0.4, gs: 0.4, final: 1 },
    approachIas: { direct: 160, loc: 140, gs: 120 },
    approachTune: { flareAgl: 16, brakeBelow: 80, brake: 0.5, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(45 + h * 24) }, // sim/ui/autopilot.js
    flapEffect: { cl: 1.24, stall: 1.4, cm: 0.33, cd: 0.075, curve: true },
    stallWarnMargin: 2,
    gearTransit: 6, gearRetractRise: 0.5,
    gearCdA: 0.62, doorCdA: 0.12, gearDragPos: [0, -1.0, 0],
    stabTrim: 5.5, trimTabs: [0.25, 0.5],
    mach: { mcr: 0.6, tuck: 0.02, stall: 3 },
    downwashAR: 10.8,
    munk: [9.5, 11],
    ref: { area: 28.8, chord: 1.72, span: 17.65 },
    rateDamp: [-5, -0.04, 0],
    groundEffect: { h: 1.2, span: 17.65, tail: 0.35 },
    steer: { deg: 20, v0: 4, v1: 36 },
    vSpeeds: { vs0: 81, vs: 96, vref: 109, vapp: 115, v1: 104, vr: 107, v2: 117, vmca: 94, vy: 140, vyse: 125, vx: 125, vmo: 263, mmo: 0.58, vle: 184, vlo: 166, vfe: [202, 202, 158], va: 184 },
    startTrim: { takeoff: 0.12, approach: 0.1, cruise: 0 },
    air: { alt: 18000, ias: 210 },
    restHeight: 1.5,
    pilotEye: [-0.43, 0.70, -1.62],
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 2.62, 8.25], side: 0, area: 6.45, chord: 1.15, AR: 4.9, cl0: 0, cm0: 0, cd0: 0.0085, stall: 16, incidence: -0.3, sweep: 17, elevator: 0.55, downwash: 0.4 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.5, 7.7], side: 0, vertical: true, area: 5.0, chord: 1.9, AR: 1.7, cl0: 0, cm0: 0, cd0: 0.0085, stall: 21, incidence: 0, sweep: 35, rudder: 0.62 },
    ],
    // fuselage + two nacelles + cooling + interference (side, vertical, frontal CdA, m^2)
    fuselageCdA: [7.5, 8.0, 0.42],
    fuselagePos: [0, 0, 0.2],
    // tyre bottom with the strut extended (the model's own pose); mains 2x 19x6.75-8 each, nose 22x6.75-10
    gear: [
      { name: 'nose', pos: [0, -1.634, -4.444], k: 105000, c: 9500, steer: true, radius: 0.285, wheelI: 0.5,
        oleo: { tireK: 4.4e5, preload: 3000, stroke: 0.22, gamma: 1.3, cc: [3800, 6400], cr: [10500, 6400], kBottom: 2e6 },
        limit: [60000, 90000], rise: 0.08, fStatic: 7000, stub: [0, -0.7, -4.4] },
      mainGear('left', -1), mainGear('right', 1),
    ],
    tireFnMax: 4.6e5,
    fuselageCap: [7e5, 3.6e7],
    fireImpact: 6e5,
    wingLoad: [3.1, -1.5, 4.65, -2.3],
    parts: {
      leftWingInner: { mass: 430, pivot: [-0.8, -0.6, 0.2], centroid: [-2.55, -0.45, 0.3], bounds: [[-4.6, -0.8, -0.9], [-0.75, 0.0, 1.5]], cap: 46000, fcap: 7.5e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 180, pivot: [-4.6, -0.2, 0.2], centroid: [-6.5, 0.05, 0.3], bounds: [[-8.83, -0.25, -0.5], [-4.6, 0.85, 1.3]], cap: 21000, fcap: 3.6e5 },
      rightWingInner: { mass: 430, pivot: [0.8, -0.6, 0.2], centroid: [2.55, -0.45, 0.3], bounds: [[0.75, -0.8, -0.9], [4.6, 0.0, 1.5]], cap: 46000, fcap: 7.5e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 180, pivot: [4.6, -0.2, 0.2], centroid: [6.5, 0.05, 0.3], bounds: [[4.6, -0.25, -0.5], [8.83, 0.85, 1.3]], cap: 21000, fcap: 3.6e5 },
      hstab: { mass: 70, pivot: [0, 2.6, 7.6], centroid: [0, 2.62, 8.4], bounds: [[-2.8, 2.5, 7.2], [2.8, 2.75, 9.2]], cap: 13000, fcap: 2e5 },
      vstab: { mass: 75, pivot: [0, 0.5, 7.0], centroid: [0, 1.6, 7.9], bounds: [[-0.1, 0.5, 5.6], [0.1, 2.6, 9.0]], cap: 14000, fcap: 2.2e5 },
    },
    hull: [
      ['noseTip', 0, -0.25, -4.84, 'fuselage', 0.6], ['noseChin', 0, -0.6, -4.0, 'fuselage', 0.5],
      ['bellyF', 0, -0.75, -2.0, 'fuselage', 0.15], ['bellyM', 0, -0.76, 0.6, 'fuselage', 0.1], ['bellyA', 0, -0.65, 3.2, 'fuselage', 0.1],
      ['tailcone1', 0, -0.35, 5.4, 'fuselage', 0.15], ['tailSkid', 0, -0.05, 7.4, 'fuselage', 0.2], ['tailEnd', 0, 0.35, 8.9, 'fuselage', 0.2],
      ['roofF', 0, 1.0, -1.2, 'fuselage', 0.3], ['roofA', 0, 1.05, 2.4, 'fuselage', 0.3],
      ['noseStub', 0, -0.7, -4.4, 'noseGear', 1.0],
      ...mirror([
        ['sideFL', -0.76, 0.1, -1.0, 'fuselage', 0.2], ['sideAL', -0.76, 0.1, 2.6, 'fuselage', 0.2],
        ['nacelleL', -2.775, -0.6, -2.6, 'leftWingInner', 0.4], ['nacelleLA', -2.775, -0.78, 0.2, 'leftWingInner', 0.3],
        ['propTipL', -2.775, -1.42, -3.27, 'leftWingInner', 0.8],
        ['wingLTE', -4.4, -0.35, 1.4, 'leftWingInner', 0.2],
        ['tipLF', -8.6, 0.24, -0.2, 'leftWingOuter', 0.4], ['tipLA', -8.6, 0.26, 0.8, 'leftWingOuter', 0.3],
        ['hstabL', -2.75, 2.62, 9.0, 'hstab', 0.3], ['leftStub', -2.76, -0.75, 0.42, 'leftGear', 0.5],
      ]),
      ['finTip', 0, 2.7, 8.8, 'vstab', 0.5],
    ],
    floats: [
      ['nose', 0, -0.1, -3.6, 2.2, 0.5, 1.6, 0.45, 0.03, 'fuselage'],
      ['cabinF', 0, 0.1, -1.0, 6.5, 0.8, 3.4, 0.25, 0.02, 'fuselage'],
      ['cabinA', 0, 0.1, 2.0, 6.5, 0.8, 3.4, 0.12, 0.02, 'fuselage'],
      ['aft', 0, 0.2, 4.8, 2.6, 0.6, 2.2, 0.08, 0.02, 'fuselage'],
      ['tailcone', 0, 0.3, 7.0, 0.6, 0.4, 1.1, 0.05, 0.02, 'fuselage'],
      ...mirror([
        ['nacelleL', -2.775, -0.2, -1.6, 1.4, 0.45, 1.8, 0.4, 0.04, 'leftWingInner'],
        ['wingLI', -2.6, -0.4, 0.3, 1.7, 0.16, 7.8, 0.16, 0.008, 'leftWingInner'],
        ['wingLO', -6.5, 0.05, 0.3, 0.75, 0.1, 5.6, 0.12, 0.008, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B350.toBody = (m) => [m[1], m[2] - CGZ, m[0] - CGX];
})();
