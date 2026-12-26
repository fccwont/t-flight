// Boeing 747-400 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.B744. Civil page four-engine wide-body, same systems as the 737 / 777 / An-225 (sim/systems/jet/
// JetSystems.js, spec-driven; >2 engines: each simulated engine drives the two engines of its side).
//
// Real aircraft (747-400, CF6-80C2B1F / PW4056 / RB211-524G/H): 4 x ~252-258 kN take-off thrust, MTOW 396,890 kg,
// MLW 285,763 kg (295,742 high-weight), OEW ~ 180,000 kg, fuel 216,840 L (~ 174 t), wing 541.2 m^2, span 64.4 m
// (with the 1.8 m winglets), AR 7.7, 1/4-chord sweep 37.5 deg, MAC 8.3 m, length 70.6 m, height 19.4 m.
// High lift: inboard Krueger flaps + outboard variable-camber Kruegers (all out from flaps 1), triple-slotted
// trailing-edge flaps, detents UP 1 5 10 20 25 30. Spoilers 6 per wing (flight + ground), inboard (all-speed) and
// outboard (low-speed) ailerons, split rudder, elevators + trimmable stabilizer.
// Speeds: Vref30 ~ 150 kt at 260 t, ~ 157 kt at MLW; V1/VR/V2 ~ 150/160/170 kt at 320 t flaps 20; Vmo 365 kt,
// Mmo 0.92, cruise M0.85 at FL330-FL370, ceiling 45,100 ft; take-off field length at MTOW ~ 3,300 m.
//
// Geometry from the visual model (FlightGear 747-400, GPL-2.0, assets/models/b744.glb, real size):
// FG frame x aft, y right, z up (m). Body (FDM) frame: nose -Z, right +X, up +Y, origin = CG (~ 20 % MAC; LEMAC at
// FG x -0.07, MAC 8.33 m, from the FG JSBSim file):   body = (fy, fz - CGZ, fx - CGX)
// Gear (tire bottoms with the struts fully extended = the model pose): 4 main bogies (4 wheels each): wing gear
// FG x 2.095, y +-5.51, body gear x 5.473, y +-1.904, all z -5.16 -> one combined contact per side at x 3.78,
// y +-3.71 (the FDM has nose / left / right legs); nose (2 wheels) x -21.99, z -5.63 in the model = fully extended; the FDM contact sits 0.43 m higher (z -5.20: the
// strut always carries ~ 0.4 m of pre-compression on the ground, B744Aircraft adds it to the drawn nose stroke) so
// the 747 sits level like the real one (wheelbase 25.8 m).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 1.6, CGZ = -0.3;
  const B = (x, y, z) => [+y.toFixed(3), +(z - CGZ).toFixed(3), +(x - CGX).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, f, part, dig) => [name, ...B(...f), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];

  FS.B744 = {
    name: 'Boeing 747-400',
    jet: true,
    airliner: true,
    heavy: true,
    // reference mass: OEW 180 t + 380 pax / bags 38 t + fuel 80 t = 298 t (a medium sector; the archipelago's
    // 2500-3000 m runways - MTOW 396.9 t would need ~ 3300 m)
    mass: 298000,
    emptyMass: 180000, mtow: 396890, mlw: 285763, maxFuel: 174000, fuelRef: 80000, payload: 38000,
    inertia: [4.1e7, 6.1e7, 2.3e7], // pitch, yaw, roll (kg m^2)
    // CF6-80C2B1F under the wing: inboard pair FG y +-13.46, outboard +-21.23; each JetSystems engine (left / right)
    // drives the two engines of its side, ffScale = the side's fuel flow (2 x CF6-80C2, TSFC ~ 0.58 in cruise)
    engines: [
      { name: 'eng1', pos: B(7.5, -21.23, -1.97), maxThrust: 254000, ffScale: 21 },
      { name: 'eng2', pos: B(0.0, -13.46, -2.58), maxThrust: 254000, ffScale: 21 },
      { name: 'eng3', pos: B(0.0, 13.46, -2.58), maxThrust: 254000, ffScale: 21 },
      { name: 'eng4', pos: B(7.5, 21.23, -1.97), maxThrust: 254000, ffScale: 21 },
    ],
    maxRPM: 2700,
    // detents UP 1 5 10 20 25 30 (fraction of 30 deg)
    flapNotches: [0, 1 / 30, 5 / 30, 10 / 30, 20 / 30, 25 / 30, 1],
    flapNames: ['UP', '1', '5', '10', '20', '25', '30'],
    flapMaxDeg: 30,
    flapTime: 55,
    // triple-slotted flaps + Kruegers: the most lift of the civil fleet
    flapEffect: { cl: 0.62, stall: -3.0, cm: 0.12, cd: 0.065, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.55, cm: 0, time: 1.2 },
    gearTransit: 12,
    gearRetractRise: 1.6,
    gearCdA: 8.5, doorCdA: 1.6, gearDragPos: [0, -4.2, 0],
    stabTrim: 4.5,
    mach: { mcr: 0.86, tuck: 0.02, stall: 5 },
    downwashAR: 7.7,
    munk: [680, 600],
    ref: { area: 541.2, chord: 8.33, span: 64.4 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 5.5, span: 59.6, tail: 0.35 },
    steer: { deg: 70, v0: 3, v1: 30 },
    vSpeeds: { vs0: 115, vs: 145, vref: 152, vapp: 157, v1: 150, vr: 160, v2: 170, vmca: 120, vy: 300, vmo: 365, mmo: 0.92, vle: 270, vlo: 270, vfe: [280, 230, 175] },
    approachTune: { flareAgl: 20, locK: [0.03, 0.035], vs: { kp: 0.004, ki: 0.0015, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(50 + h * 24) }, // assistant's flare (sim/ui/autopilot.js)
    // approach assistant: flaps 10 on the localizer, 20 on the glideslope, 30 for landing
    approachFlaps: { loc: 10 / 30, gs: 20 / 30, final: 1 },
    approachIas: { direct: 220, loc: 190, gs: 170 },
    startTrim: { takeoff: -0.1, approach: 0.08, cruise: -0.03 },
    takeoffFlap: 20 / 30,
    restHeight: 4.7,
    // captain's eye = the FG 747-400 view 0 (x -24.05, 0.55 m left, 3.8 m up: the upper-deck flight deck); the
    // flight deck itself is the next stage (placeholder now)
    pilotEye: B(-24.05, -0.55, 3.8),
    modelFrame: { cgx: CGX, cgz: CGZ },
    minRunway: 2400,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha): side of body 3.2 m .. 16 m (inboard flaps, inboard aileron, inboard
      // Kruegers); outer 16 m .. tip 32.2 m (outboard flaps, outboard aileron, VC Kruegers, winglet)
      { name: 'wingLI', part: 'leftWingInner', pos: B(-1.0, -9.6, -1.1), side: -1, area: 147, chord: 11.5, AR: 7.7, cl0: 0.25, cm0: -0.07, cd0: 0.006, stall: 15, incidence: 1.5, dihedral: 7, sweep: 37.5, flap: true, spoiler: true, aileron: 0.25 },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(4.4, -24.1, 0.7), side: -1, area: 123.6, chord: 7.6, AR: 7.7, cl0: 0.25, cm0: -0.07, cd0: 0.006, stall: 15.5, incidence: -0.5, dihedral: 7, sweep: 37.5, flap: true, spoiler: true, aileron: 0.4 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(-1.0, 9.6, -1.1), side: 1, area: 147, chord: 11.5, AR: 7.7, cl0: 0.25, cm0: -0.07, cd0: 0.006, stall: 15, incidence: 1.5, dihedral: 7, sweep: 37.5, flap: true, spoiler: true, aileron: -0.25 },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(4.4, 24.1, 0.7), side: 1, area: 123.6, chord: 7.6, AR: 7.7, cl0: 0.25, cm0: -0.07, cd0: 0.006, stall: 15.5, incidence: -0.5, dihedral: 7, sweep: 37.5, flap: true, spoiler: true, aileron: -0.4 },
      { name: 'hstab', part: 'hstab', pos: B(34.6, 0, 2.8), side: 0, area: 136.6, chord: 6.4, AR: 3.6, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -0.1, sweep: 37.5, elevator: 0.6, downwash: 0.7 },
      { name: 'vstab', part: 'vstab', pos: B(34.0, 0, 8.6), side: 0, vertical: true, area: 77.1, chord: 8.0, AR: 2.2, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 45, rudder: 0.55 },
    ],
    fuselageCdA: [70, 78, 5.2], // side, vertical, frontal (incl. the four CF6 nacelles)
    fuselagePos: [0, 0.8, -2],
    gear: [
      { name: 'nose', pos: B(-21.99, 0, -5.2), k: 2.6e6, c: 1.2e5, steer: true, radius: 0.62, wheelI: 14,
        oleo: { tireK: 2.6e6, preload: 130000, stroke: 0.5, gamma: 1.3, cc: [45000, 90000], cr: [120000, 70000], kBottom: 2e7 },
        limit: [1.5e6, 2.3e6], rise: 0.25, fStatic: 250000, stub: B(-21.99, 0, -2.2) },
      { name: 'left', pos: B(3.78, -3.71, -5.16), k: 3.4e7, c: 1.0e6, brake: true, radius: 0.625, wheelI: 400, brakeTorque: 6.0e5,
        oleo: { tireK: 3.4e7, preload: 8.0e5, stroke: 0.55, gamma: 1.3, cc: [300000, 600000], cr: [850000, 480000], kBottom: 2.8e8 },
        limit: [9.0e6, 1.3e7], rise: 0.3, fStatic: 1.35e6, stub: B(3.78, -3.3, -2.3) },
      { name: 'right', pos: B(3.78, 3.71, -5.16), k: 3.4e7, c: 1.0e6, brake: true, radius: 0.625, wheelI: 400, brakeTorque: 6.0e5,
        oleo: { tireK: 3.4e7, preload: 8.0e5, stroke: 0.55, gamma: 1.3, cc: [300000, 600000], cr: [850000, 480000], kBottom: 2.8e8 },
        limit: [9.0e6, 1.3e7], rise: 0.3, fStatic: 1.35e6, stub: B(3.78, 3.3, -2.3) },
    ],
    tireFnMax: 2.4e7,
    fuselageCap: [5.5e7, 2.8e9],
    fireImpact: 3.2e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 17000, pivot: B(-2, -3.2, -1.8), centroid: B(1, -9.6, -1.1), bounds: box(B(-11, -3.2, -3), B(10, -16, 1)), cap: 6e6, fcap: 1e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 10000, pivot: B(4, -16, -0.3), centroid: B(9, -24, 0.7), bounds: box(B(0, -16, -1), B(22, -32.8, 3.3)), cap: 2.5e6, fcap: 5e7 },
      rightWingInner: { mass: 17000, pivot: B(-2, 3.2, -1.8), centroid: B(1, 9.6, -1.1), bounds: box(B(-11, 3.2, -3), B(10, 16, 1)), cap: 6e6, fcap: 1e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 10000, pivot: B(4, 16, -0.3), centroid: B(9, 24, 0.7), bounds: box(B(0, 16, -1), B(22, 32.8, 3.3)), cap: 2.5e6, fcap: 5e7 },
      hstab: { mass: 4500, pivot: B(30, 0, 2.3), centroid: B(35, 0, 2.8), bounds: box(B(29, -11.2, 1.6), B(40.3, 11.2, 4)), cap: 1e6, fcap: 1.5e7 },
      vstab: { mass: 4000, pivot: B(26, 0, 3.5), centroid: B(34, 0, 8.6), bounds: box(B(23.3, -0.6, 3.5), B(41.2, 0.6, 14.4)), cap: 1e6, fcap: 1.5e7 },
    },
    hull: [
      hp('noseTip', [-29.8, 0, 0.4], 'fuselage', 0.6), hp('noseChin', [-28.6, 0, -1.6], 'fuselage', 0.6),
      hp('bellyF', [-22, 0, -2.75], 'fuselage', 0.15), hp('bellyF2', [-12, 0, -2.9], 'fuselage', 0.1),
      hp('bellyM', [-2, 0, -2.94], 'fuselage', 0.1), hp('bellyM2', [8, 0, -2.94], 'fuselage', 0.1), hp('bellyA', [17, 0, -2.85], 'fuselage', 0.1),
      hp('tail1', [23, 0, -2.4], 'fuselage', 0.1), hp('tailSkid', [27, 0, -1.9], 'fuselage', 0.15), hp('tailcone', [33, 0, -0.6], 'fuselage', 0.2),
      hp('tailEnd', [38.7, 0, 1.6], 'fuselage', 0.2),
      hp('roofF', [-22, 0, 5.1], 'fuselage', 0.3), hp('roofU', [-8, 0, 5.1], 'fuselage', 0.3), hp('roofM', [5, 0, 3.4], 'fuselage', 0.3), hp('roofA', [22, 0, 3.2], 'fuselage', 0.3),
      ['noseStub', ...B(-21.99, 0, -2.2), 'noseGear', 1.0],
      hp('finTip', [40.8, 0, 14.3], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-18, -3.25, 0.2], 'fuselage', 0.2), hp('sideAL', [15, -3.25, 0.2], 'fuselage', 0.2),
        hp('bellyFL', [-10, -2.4, -2.2], 'fuselage', 0.15), hp('bellyAL', [14, -2.4, -2.2], 'fuselage', 0.15),
        hp('nacelle2L', [-3.2, -13.46, -3.9], 'leftWingInner', 0.35), hp('nacelle2LA', [2.5, -13.46, -3.4], 'leftWingInner', 0.3),
        hp('nacelle1L', [4.3, -21.23, -3.3], 'leftWingOuter', 0.35), hp('nacelle1LA', [10, -21.23, -2.8], 'leftWingOuter', 0.3),
        hp('wingLRootLE', [-10, -3.5, -1.9], 'leftWingInner', 0.4), hp('wingLMidLE', [1, -16.0, -0.6], 'leftWingInner', 0.4),
        hp('wingLMidTE', [9.5, -16.0, -0.4], 'leftWingInner', 0.2),
        hp('wingLOutLE', [11, -27.0, 1.0], 'leftWingOuter', 0.4), hp('wingLOutTE', [16, -27.0, 1.1], 'leftWingOuter', 0.2),
        hp('wingTipL', [18.5, -32.4, 1.4], 'leftWingOuter', 0.4),
        hp('hstabL', [39.5, -11.0, 3.8], 'hstab', 0.3),
        ['leftStub', ...B(3.78, -3.3, -2.3), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(-24, 0, 0.5), 160, 3.2, 45, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(-12, 0, 0.3), 650, 3.2, 150, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(3, 0, 0.3), 650, 3.2, 150, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(17, 0, 0.3), 550, 3.1, 130, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(28, 0, 0.6), 200, 2.5, 60, 0.2, 0.005, 'fuselage'],
      ['hstab', ...B(35, 0, 2.8), 14, 0.3, 100, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(0, -13.46, -2.58), 30, 1.4, 14, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(1, -9.6, -1.1), 55, 0.6, 105, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(9, -24, 0.7), 32, 0.4, 85, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.B744.toBody = (f) => B(f[0], f[1], f[2]);
})();
