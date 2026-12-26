// Airbus A320-200 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.A320. Civil page narrow-body twin, same systems as the 737 / 777 (sim/systems/jet/JetSystems.js,
// spec-driven); the Airbus flight deck (sim/aircraft/a320/) adds FCU / A/THR detents / ECAM on top.
//
// Real aircraft (A320-214, CFM56-5B4): 2 x 120 kN (27,000 lbf) take-off thrust, MTOW 78,000 kg, MLW 66,000 kg,
// OEW ~ 42,600 kg, fuel 24,210 L (~ 19 t), wing 122.6 m^2, span 34.1 m with the wingtip fences (35.8 m with
// sharklets), AR 9.5, 1/4-chord sweep 25 deg, MAC 4.19 m, length 37.57 m, height 11.76 m, wheelbase 12.64 m,
// track 7.59 m. High lift: 5 slats + 2 Fowler flaps per wing, CONFIG 0 / 1 / 1+F / 2 / 3 / FULL (slats 0 18 18 22 22 27,
// flaps 0 0 10 15 20 35 deg). 5 spoilers per wing (2-5 roll, 2-4 speedbrake, all ground), 1 aileron per wing.
// Speeds: Vref FULL ~ 130-138 kt at 60-64 t, V1 / VR / V2 ~ 140 / 145 / 150 kt at 70 t CONF 1+F, VMO 350 kt,
// MMO 0.82, cruise M0.78 at FL350-FL390, ceiling 39,800 ft; take-off field length at MTOW ~ 2,100 m.
//
// Geometry from the visual model (FlightGear A320-family, GPL-2.0, assets/models/a320.glb, real size; the converter
// keeps the FG model frame incl. the +0.83 m z offset of the fuselage / engines sub-models):
// FG frame x aft, y right, z up (m). Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG (~ 25 % MAC: JSBSim
// AERORP x -2.27):   body = (fy, fz - CGZ, fx - CGX)
// Gear (tire bottoms with the struts fully extended = the model pose): nose x -13.655, z -3.51; mains x -1.13,
// y +-3.87, z -3.56 (JSBSim contacts x -13.65 / -1.14, z -4.36 + VRP 0.83 = -3.53).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -2.2, CGZ = -0.1;
  const B = (x, y, z) => [+y.toFixed(3), +(z - CGZ).toFixed(3), +(x - CGX).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, f, part, dig) => [name, ...B(...f), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];

  FS.A320 = {
    name: 'Airbus A320-200',
    jet: true,
    airliner: true,
    airbus: true,
    // reference mass: OEW 42.6 t + 150 pax / bags 13.5 t + fuel 8 t = 64.1 t
    mass: 64100,
    emptyMass: 42600, mtow: 78000, mlw: 66000, maxFuel: 18700, fuelRef: 8000, payload: 13500,
    inertia: [3.2e6, 4.6e6, 1.5e6], // pitch, yaw, roll (kg m^2)
    // CFM56-5B4 under the wing (fan FG x -6.67, nacelle centre y +-5.63, z -1.45): thrust line 1.35 m below the CG
    engines: [
      { name: 'left', pos: B(-5.0, -5.63, -1.45), maxThrust: 120000, ffScale: 5.0 },
      { name: 'right', pos: B(-5.0, 5.63, -1.45), maxThrust: 120000, ffScale: 5.0 },
    ],
    maxRPM: 2700,
    // CONFIG 0 1 1+F 2 3 FULL: the FDM flap value = config / 5 (A320Aircraft maps it to slat / flap angles)
    flapNotches: [0, 0.2, 0.4, 0.6, 0.8, 1],
    flapNames: ['0', '1', '1+F', '2', '3', 'FULL'],
    flapMaxDeg: 35,
    flapTime: 30,
    flapEffect: { cl: 0.9, stall: -3.0, cm: 0.04, cd: 0.08, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.0 },
    gearTransit: 10,
    gearRetractRise: 1.0,
    gearCdA: 2.3, doorCdA: 0.5, gearDragPos: [0, -2.4, 0],
    stabTrim: 4.5,
    mach: { mcr: 0.76, tuck: 0.02, stall: 5 },
    downwashAR: 9.5,
    munk: [150, 135],
    ref: { area: 122.6, chord: 4.19, span: 34.1 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 3.0, span: 30, tail: 0.35 },
    steer: { deg: 75, v0: 3, v1: 32 }, // tiller (75 deg) through the rudder pedals / keys below 3 m/s .. none above 32 m/s
    vSpeeds: { vs0: 100, vs: 135, vref: 133, vapp: 138, v1: 138, vr: 143, v2: 149, vmca: 105, vy: 290, vmo: 350, mmo: 0.82, vle: 280, vlo: 250, vfe: [230, 215, 200, 185, 177] },
    approachTune: { flareAgl: 14, vs: { kp: 0.008, ki: 0.003, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(60 + h * 32) }, // assistant's flare (sim/ui/autopilot.js)
    // approach assistant: CONF 2 on the localizer, 3 on the glideslope, FULL for landing
    approachFlaps: { loc: 0.6, gs: 0.8, final: 1 },
    approachIas: { direct: 210, loc: 180, gs: 160 },
    startTrim: { takeoff: 0.1, approach: 0.08, cruise: -0.05 },
    takeoffFlap: 0.4, // CONF 1+F
    restHeight: 3.3,
    // captain's eye = the FG A320 view 0 (x -16.193, 0.45 m left, z 1.403)
    pilotEye: B(-16.193, -0.45, 1.403),
    modelFrame: { cgx: CGX, cgz: CGZ },
    minRunway: 1800,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha): side of body 2 m .. flap break 6.4 m; outer 6.4 m .. tip 17 m
      { name: 'wingLI', part: 'leftWingInner', pos: B(-2.95, -4.2, -0.4), side: -1, area: 33.5, chord: 5.4, AR: 9.5, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 1.5, dihedral: 5, sweep: 25, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(0.45, -11.0, 0.55), side: -1, area: 27.8, chord: 3.0, AR: 9.5, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: 5, sweep: 25, flap: true, spoiler: true, aileron: 0.5 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(-2.95, 4.2, -0.4), side: 1, area: 33.5, chord: 5.4, AR: 9.5, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15, incidence: 1.5, dihedral: 5, sweep: 25, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(0.45, 11.0, 0.55), side: 1, area: 27.8, chord: 3.0, AR: 9.5, cl0: 0.25, cm0: -0.05, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: 5, sweep: 25, flap: true, spoiler: true, aileron: -0.5 },
      { name: 'hstab', part: 'hstab', pos: B(15.6, 0, 1.7), side: 0, area: 31.0, chord: 2.8, AR: 5.0, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -1.0, sweep: 29, elevator: 0.6, downwash: 0.75 },
      { name: 'vstab', part: 'vstab', pos: B(15.8, 0, 5.0), side: 0, vertical: true, area: 21.5, chord: 4.4, AR: 1.8, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 34, rudder: 0.55 },
    ],
    fuselageCdA: [19, 21, 1.45],
    fuselagePos: [0, 0.1, 0],
    gear: [
      { name: 'nose', pos: B(-13.655, 0, -3.51), k: 1.3e6, c: 60000, steer: true, radius: 0.38, wheelI: 4,
        oleo: { tireK: 1.3e6, preload: 22400, stroke: 0.3, gamma: 1.3, cc: [8000, 16000], cr: [24000, 14000], kBottom: 1e7 },
        limit: [230000, 340000], rise: 0.12, fStatic: 40000, stub: B(-13.655, 0, -1.6) },
      { name: 'left', pos: B(-0.93, -3.87, -3.56), k: 6.3e6, c: 200000, brake: true, radius: 0.585, wheelI: 50, brakeTorque: 80000,
        oleo: { tireK: 6.3e6, preload: 159000, stroke: 0.4, gamma: 1.3, cc: [55000, 110000], cr: [160000, 90000], kBottom: 5e7 },
        limit: [1.7e6, 2.5e6], rise: 0.2, fStatic: 295000, stub: B(-1.13, -3.6, -1.3) },
      { name: 'right', pos: B(-0.93, 3.87, -3.56), k: 6.3e6, c: 200000, brake: true, radius: 0.585, wheelI: 50, brakeTorque: 80000,
        oleo: { tireK: 6.3e6, preload: 159000, stroke: 0.4, gamma: 1.3, cc: [55000, 110000], cr: [160000, 90000], kBottom: 5e7 },
        limit: [1.7e6, 2.5e6], rise: 0.2, fStatic: 295000, stub: B(-1.13, 3.6, -1.3) },
    ],
    tireFnMax: 4e6,
    fuselageCap: [1.1e7, 5e8],
    fireImpact: 8e6,
    wingLoad: [3.2, -1.4, 4.5, -2.0],
    parts: {
      leftWingInner: { mass: 2600, pivot: B(-3, -2.0, -0.8), centroid: B(-2.6, -4.2, -0.4), bounds: box(B(-6.2, -2.0, -1.2), B(0.4, -6.4, 0.3)), cap: 450000, fcap: 9e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 1800, pivot: B(-1.5, -6.4, -0.1), centroid: B(0.8, -11.0, 0.55), bounds: box(B(-4.0, -6.4, -0.6), B(3.4, -17.1, 1.8)), cap: 220000, fcap: 4.5e6 },
      rightWingInner: { mass: 2600, pivot: B(-3, 2.0, -0.8), centroid: B(-2.6, 4.2, -0.4), bounds: box(B(-6.2, 2.0, -1.2), B(0.4, 6.4, 0.3)), cap: 450000, fcap: 9e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 1800, pivot: B(-1.5, 6.4, -0.1), centroid: B(0.8, 11.0, 0.55), bounds: box(B(-4.0, 6.4, -0.6), B(3.4, 17.1, 1.8)), cap: 220000, fcap: 4.5e6 },
      hstab: { mass: 700, pivot: B(14, 0, 1.2), centroid: B(15.6, 0, 1.7), bounds: box(B(13, -6.4, 0.9), B(17.6, 6.4, 2.5)), cap: 140000, fcap: 2.5e6 },
      vstab: { mass: 600, pivot: B(12.5, 0, 2.0), centroid: B(15.8, 0, 5.0), bounds: box(B(11.5, -0.45, 2.0), B(18.4, 0.45, 8.7)), cap: 180000, fcap: 3e6 },
    },
    hull: [
      hp('noseTip', [-18.8, 0, 0.0], 'fuselage', 0.6), hp('noseChin', [-17.8, 0, -1.0], 'fuselage', 0.6),
      hp('bellyF', [-13.6, 0, -1.7], 'fuselage', 0.15), hp('bellyF2', [-8, 0, -1.8], 'fuselage', 0.1),
      hp('bellyM', [-2, 0, -1.82], 'fuselage', 0.1), hp('bellyM2', [4, 0, -1.8], 'fuselage', 0.1), hp('bellyA', [8, 0, -1.7], 'fuselage', 0.1),
      hp('tail1', [10, 0, -1.5], 'fuselage', 0.1), hp('tailSkid', [12.5, 0, -1.1], 'fuselage', 0.15), hp('tailcone', [15.5, 0, -0.2], 'fuselage', 0.2),
      hp('tailEnd', [18.8, 0, 0.9], 'fuselage', 0.2),
      hp('roofF', [-13, 0, 2.1], 'fuselage', 0.3), hp('roofM', [-2, 0, 2.15], 'fuselage', 0.3), hp('roofA', [8, 0, 2.1], 'fuselage', 0.3),
      ['noseStub', ...B(-13.655, 0, -1.6), 'noseGear', 1.0],
      hp('finTip', [18.0, 0, 8.6], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-10, -1.98, 0.2], 'fuselage', 0.2), hp('sideAL', [6, -1.98, 0.2], 'fuselage', 0.2),
        hp('bellyFL', [-8, -1.4, -1.4], 'fuselage', 0.15), hp('bellyAL', [5, -1.4, -1.4], 'fuselage', 0.15),
        hp('nacelleLF', [-7.4, -5.63, -2.55], 'leftWingInner', 0.35), hp('nacelleLA', [-3.8, -5.63, -2.2], 'leftWingInner', 0.3),
        hp('nacelleLO', [-6.5, -6.65, -1.45], 'leftWingInner', 0.3),
        hp('wingLRootLE', [-5.8, -2.2, -0.75], 'leftWingInner', 0.4), hp('wingLMidLE', [-3.5, -6.4, -0.3], 'leftWingInner', 0.4),
        hp('wingLMidTE', [0.4, -6.4, -0.3], 'leftWingInner', 0.2),
        hp('wingLOutLE', [-0.5, -12.0, 0.6], 'leftWingOuter', 0.4), hp('wingLOutTE', [2.3, -12.0, 0.6], 'leftWingOuter', 0.2),
        hp('wingTipL', [2.0, -16.3, 1.0], 'leftWingOuter', 0.4), hp('fenceL', [2.7, -17.05, 1.7], 'leftWingOuter', 0.4),
        hp('hstabL', [17.0, -6.3, 2.3], 'hstab', 0.3),
        ['leftStub', ...B(-1.13, -3.6, -1.3), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(-16, 0, 0.2), 25, 1.5, 8, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(-9, 0, 0.2), 110, 1.95, 30, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(-1, 0, 0.2), 110, 1.95, 30, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(7, 0, 0.2), 100, 1.95, 30, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(12.5, 0, 0.5), 40, 1.5, 14, 0.2, 0.005, 'fuselage'],
      ['tailcone', ...B(16.5, 0, 1.0), 10, 0.9, 5, 0.1, 0.005, 'fuselage'],
      ['hstab', ...B(15.6, 0, 1.7), 2, 0.15, 30, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(-5.5, -5.63, -1.45), 6, 1.0, 5, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(-2.6, -4.2, -0.4), 14, 0.3, 30, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(0.8, -11.0, 0.55), 8, 0.2, 25, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.A320.toBody = (f) => B(f[0], f[1], f[2]);
})();
