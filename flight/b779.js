// Boeing 777-9 (777X) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.B779. Civil page wide-body, same systems as the Learjet / 737 (sim/systems/jet/JetSystems.js, spec-driven).
//
// Real aircraft (777-9 / GE9X-105B1A): 2 x 470 kN (105,000 lbf) take-off thrust, MTOW 351,534 kg, MLW ~ 266,000 kg,
// OEW ~ 181,000 kg, fuel capacity 197,977 L (~ 158 t), wing 516.7 m^2, span 71.75 m (64.85 m with the 3.5 m folding
// wingtips raised), AR ~ 10, 1/4-chord sweep ~ 31.6 deg, length 76.72 m, height 19.5 m, fuselage 6.2 m.
// Flaps UP-1-5-15-20-25-30 (single-slotted, drooped-spoiler / flaperon inboard), slats, 7 spoilers per wing.
// Cruise M0.85 (Mmo 0.89), ceiling 43,100 ft; Vref30 ~ 150 kt at typical landing weight; take-off field length at
// MTOW ~ 3,000 m. Folding wingtips: raised on the ground (gate span 64.85 m), lowered before the runway (the take-off
// configuration warning sounds otherwise), raised again after landing below 50 kt.
//
// Geometry from the visual model (FlightGear 777-X9 by Franck VMD, GPL-2.0, assets/models/b779.glb, real size):
// FG frame x aft, y right, z up (m). Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG (~ 27 % MAC):
//   body = (fy, fz - CGZ, fx - CGX)       CG at FG x 4.2, z -0.8
// Gear (tire bottoms with the struts fully extended = the model pose): mains = 6-wheel bogies, middle axle FG x 7.0,
// y +-5.62, z -5.70; nose (2 wheels) x -26.23, z -5.62 (wheelbase 33.2 m -> ~ 8 % nose load).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 4.2, CGZ = -0.8;
  const B = (x, y, z) => [+y.toFixed(3), +(z - CGZ).toFixed(3), +(x - CGX).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, f, part, dig) => [name, ...B(...f), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];

  FS.B779 = {
    name: 'Boeing 777-9',
    jet: true,
    airliner: true,
    heavy: true,
    // reference mass: OEW 181 t + 400 pax / bags 44 t + fuel 60 t (a medium sector; fits the archipelago's
    // 2400-3000 m runways, MTOW 351.5 t would need ~ 3000 m)
    mass: 285000,
    emptyMass: 181000, mtow: 351534, mlw: 266000, maxFuel: 158000, fuelRef: 60000, payload: 44000,
    inertia: [3.6e7, 6.6e7, 3.2e7], // pitch, yaw, roll (kg m^2)
    // GE9X under the wing: thrust line ~ 1.9 m below the CG -> power up pitches the nose up a little
    engines: [
      { name: 'left', pos: B(-4.0, -10.66, -2.69), maxThrust: 470000, ffScale: 15.5 },
      { name: 'right', pos: B(-4.0, 10.66, -2.69), maxThrust: 470000, ffScale: 15.5 },
    ],
    maxRPM: 2700,
    // detents UP 1 5 15 20 25 30 (fraction of 30 deg)
    flapNotches: [0, 1 / 30, 5 / 30, 15 / 30, 20 / 30, 25 / 30, 1],
    flapNames: ['UP', '1', '5', '15', '20', '25', '30'],
    flapMaxDeg: 30,
    flapTime: 40,
    flapEffect: { cl: 0.55, stall: -3.0, cm: 0.1, cd: 0.06, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.2 },
    gearTransit: 10,
    gearRetractRise: 1.6,
    gearCdA: 7, doorCdA: 1.4, gearDragPos: [0, -4.0, 0],
    stabTrim: 4.5,
    mach: { mcr: 0.84, tuck: 0.02, stall: 5 },
    downwashAR: 10,
    munk: [620, 560],
    ref: { area: 516.7, chord: 8.0, span: 71.75 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 5.5, span: 64, tail: 0.35 },
    steer: { deg: 70, v0: 3, v1: 30 },
    vSpeeds: { vs0: 112, vs: 140, vref: 150, vapp: 155, v1: 150, vr: 155, v2: 165, vmca: 115, vy: 290, vmo: 330, mmo: 0.89, vle: 270, vlo: 270, vfe: [235, 215, 170] },
    approachTune: { flareAgl: 20, locK: [0.03, 0.035], vs: { kp: 0.004, ki: 0.0015, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(50 + h * 24) }, // assistant's flare (sim/ui/autopilot.js)
    // approach assistant: flaps 5 on the localizer, 20 on the glideslope, 30 for landing
    approachFlaps: { loc: 5 / 30, gs: 20 / 30, final: 1 },
    approachIas: { direct: 220, loc: 190, gs: 165 },
    startTrim: { takeoff: -0.05, approach: 0.08, cruise: -0.03 },
    takeoffFlap: 15 / 30,
    restHeight: 4.69,
    // captain's eye (FG 777-X9 view 0: x -29.75, 0.57 m left, 0.8 m up); the flight deck itself is the next stage
    pilotEye: B(-29.75, -0.57, 0.8),
    modelFrame: { cgx: CGX, cgz: CGZ },
    minRunway: 2400,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha): side of body 3.1 m .. 16.6 m (flaps, flaperon, spoilers); outer to the
      // tip 35.9 m (outboard flaps, aileron, folding tip)
      { name: 'wingLI', part: 'leftWingInner', pos: B(0.9, -9.8, -0.85), side: -1, area: 158, chord: 11.6, AR: 10, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15, incidence: 1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(8.9, -24.5, 1.15), side: -1, area: 100.35, chord: 5.4, AR: 10, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true, aileron: 0.55 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(0.9, 9.8, -0.85), side: 1, area: 158, chord: 11.6, AR: 10, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15, incidence: 1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(8.9, 24.5, 1.15), side: 1, area: 100.35, chord: 5.4, AR: 10, cl0: 0.28, cm0: -0.06, cd0: 0.0058, stall: 15.5, incidence: -1.0, dihedral: 6, sweep: 31.6, flap: true, spoiler: true, aileron: -0.55 },
      { name: 'hstab', part: 'hstab', pos: B(39.0, 0, 1.6), side: 0, area: 101, chord: 6.0, AR: 6.1, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -1.0, sweep: 35, elevator: 0.6, downwash: 0.72 },
      { name: 'vstab', part: 'vstab', pos: B(37.4, 0, 7.4), side: 0, vertical: true, area: 53, chord: 7.6, AR: 2.4, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 38, rudder: 0.55 },
    ],
    fuselageCdA: [62, 68, 4.6], // side, vertical, frontal (frontal includes the two 3.4 m GE9X nacelles)
    fuselagePos: [0, 0.6, 0],
    gear: [
      { name: 'nose', pos: B(-26.23, 0, -5.62), k: 2.4e6, c: 1.1e5, steer: true, radius: 0.55, wheelI: 12,
        oleo: { tireK: 2.4e6, preload: 120000, stroke: 0.42, gamma: 1.3, cc: [40000, 80000], cr: [110000, 65000], kBottom: 2e7 },
        limit: [1.4e6, 2.1e6], rise: 0.25, fStatic: 230000, stub: B(-26.3, 0, -2.4) },
      { name: 'left', pos: B(7.0, -5.62, -5.7), k: 3.0e7, c: 9e5, brake: true, radius: 0.66, wheelI: 300, brakeTorque: 4.5e5,
        oleo: { tireK: 3.0e7, preload: 7.2e5, stroke: 0.5, gamma: 1.3, cc: [260000, 520000], cr: [760000, 420000], kBottom: 2.5e8 },
        limit: [8.0e6, 1.15e7], rise: 0.3, fStatic: 1.28e6, stub: B(7.0, -5.0, -1.6) },
      { name: 'right', pos: B(7.0, 5.62, -5.7), k: 3.0e7, c: 9e5, brake: true, radius: 0.66, wheelI: 300, brakeTorque: 4.5e5,
        oleo: { tireK: 3.0e7, preload: 7.2e5, stroke: 0.5, gamma: 1.3, cc: [260000, 520000], cr: [760000, 420000], kBottom: 2.5e8 },
        limit: [8.0e6, 1.15e7], rise: 0.3, fStatic: 1.28e6, stub: B(7.0, 5.0, -1.6) },
    ],
    tireFnMax: 2.2e7,
    fuselageCap: [5e7, 2.5e9],
    fireImpact: 3e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 16000, pivot: B(2, -3.1, -1.5), centroid: B(2.5, -9.5, -0.8), bounds: box(B(-8, -3.1, -3), B(13, -16.6, 1.5)), cap: 6e6, fcap: 1e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 9000, pivot: B(6, -16.6, 0.3), centroid: B(10, -24, 1.2), bounds: box(B(1, -16.6, -0.6), B(20, -36, 2.6)), cap: 2.5e6, fcap: 5e7 },
      rightWingInner: { mass: 16000, pivot: B(2, 3.1, -1.5), centroid: B(2.5, 9.5, -0.8), bounds: box(B(-8, 3.1, -3), B(13, 16.6, 1.5)), cap: 6e6, fcap: 1e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 9000, pivot: B(6, 16.6, 0.3), centroid: B(10, 24, 1.2), bounds: box(B(1, 16.6, -0.6), B(20, 36, 2.6)), cap: 2.5e6, fcap: 5e7 },
      hstab: { mass: 4000, pivot: B(35, 0, 1.2), centroid: B(40, 0, 1.6), bounds: box(B(33.5, -12.6, 0.4), B(45.8, 12.6, 2.8)), cap: 1e6, fcap: 1.5e7 },
      vstab: { mass: 3500, pivot: B(31, 0, 2.6), centroid: B(38, 0, 7.5), bounds: box(B(29, -0.6, 2.4), B(45.2, 0.6, 13.8)), cap: 1e6, fcap: 1.5e7 },
    },
    hull: [
      hp('noseTip', [-31.9, 0, -0.5], 'fuselage', 0.6), hp('noseChin', [-30.5, 0, -2.3], 'fuselage', 0.6),
      hp('bellyF', [-26, 0, -3.4], 'fuselage', 0.15), hp('bellyF2', [-15, 0, -3.15], 'fuselage', 0.1),
      hp('bellyM', [-2, 0, -3.45], 'fuselage', 0.1), hp('bellyM2', [8, 0, -3.42], 'fuselage', 0.1), hp('bellyA', [20, 0, -3.5], 'fuselage', 0.1),
      hp('tail1', [27, 0, -2.6], 'fuselage', 0.1), hp('tailSkid', [31.5, 0, -2.05], 'fuselage', 0.15), hp('tailcone', [36, 0, -0.9], 'fuselage', 0.2),
      hp('tailEnd', [43.6, 0, 0.7], 'fuselage', 0.2),
      hp('roofF', [-22, 0, 3.2], 'fuselage', 0.3), hp('roofM', [0, 0, 3.3], 'fuselage', 0.3), hp('roofA', [26, 0, 3.0], 'fuselage', 0.3),
      ['noseStub', ...B(-26.3, 0, -2.4), 'noseGear', 1.0],
      hp('finTip', [43.5, 0, 13.7], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-20, -3.1, 0], 'fuselage', 0.2), hp('sideAL', [18, -3.1, 0], 'fuselage', 0.2),
        hp('bellyFL', [-12, -2.2, -2.6], 'fuselage', 0.15), hp('bellyAL', [16, -2.2, -2.7], 'fuselage', 0.15),
        hp('nacelleLF', [-5.9, -10.66, -4.9], 'leftWingInner', 0.35), hp('nacelleLA', [-0.5, -10.66, -4.2], 'leftWingInner', 0.3),
        hp('nacelleLO', [-5.9, -12.9, -2.7], 'leftWingInner', 0.3),
        hp('wingLRootLE', [-4.6, -4.0, -1.6], 'leftWingInner', 0.4), hp('wingLMidLE', [1.2, -16.0, -0.3], 'leftWingInner', 0.4),
        hp('wingLMidTE', [12.0, -16.0, 0.4], 'leftWingInner', 0.2),
        hp('wingLOutLE', [9.0, -27.0, 1.5], 'leftWingOuter', 0.4), hp('wingLOutTE', [14.5, -27.0, 1.5], 'leftWingOuter', 0.2),
        hp('wingTipL', [16.8, -35.8, 2.3], 'leftWingOuter', 0.4),
        hp('hstabL', [44.8, -12.4, 2.5], 'hstab', 0.3),
        ['leftStub', ...B(7.0, -5.0, -1.6), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(-27, 0, 0), 150, 3.0, 40, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(-14, 0, 0), 600, 3.1, 140, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(2, 0, 0), 600, 3.1, 140, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(18, 0, 0), 550, 3.1, 130, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(31, 0, 0.3), 200, 2.5, 60, 0.2, 0.005, 'fuselage'],
      ['hstab', ...B(40, 0, 1.6), 12, 0.3, 90, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(-3.5, -10.66, -2.69), 35, 1.7, 18, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(2.5, -9.5, -0.8), 55, 0.6, 110, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(10, -24, 1.2), 30, 0.4, 80, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B779.toBody = (f) => B(f[0], f[1], f[2]);
})();
