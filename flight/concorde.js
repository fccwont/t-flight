// Aérospatiale / BAC Concorde flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.CONCORDE. Civil page supersonic airliner, same systems as the Learjet / 737 / An-225
// (sim/systems/jet/JetSystems.js: the two simulated engines each drive the two Olympus of their side, plus spec.reheat).
//
// Real aircraft (BA / AF production, Olympus 593 Mk 610): span 25.6 m, length 61.66 m, height 12.2 m, wing 358.25 m^2
// (ogival "ogee" delta, AR 1.83, no flaps or slats: lift at low speed comes from high AoA and the leading-edge vortices),
// OEW ~78.7 t, max fuel 95.7 t (119,500 l), max payload ~12.7 t (100 pax), MTOW 185.07 t, MLW 111.13 t.
// 4 x Rolls-Royce/SNECMA Olympus 593: 140 kN dry, ~169 kN with reheat (take-off and the transonic acceleration
// M0.95 -> M1.7), variable intake ramps (the intake supplies most of the compression at M2), "eyelid" secondary
// nozzles = thrust reversers. Cruise M2.02 at FL500-FL600 (cruise climb), service ceiling 60,000 ft, Vmo 400 KIAS,
// Mmo 2.04. Take-off: Vr ~195-200 kt, liftoff ~215-220 kt at ~13 deg; approach Vref ~160 kt at ~11 deg pitch with the
// nose at 12.5 deg. Six elevons (3 per side, pitch + roll), two-section rudder. Droop nose 0 / 5 / 12.5 deg with the
// retractable visor (visor down before the nose droops).
//
// Here the "flaps" lever is the nose / visor lever: 0 = visor UP (supersonic), 1/3 = visor DOWN nose 0, 2/3 = nose 5 deg
// (taxi / take-off), 1 = nose 12.5 deg (landing). It adds only a little drag.
//
// Geometry from the visual model (Sketchfab "Concorde 3D Model" by thomas333, CC-BY-4.0, assets/models/concorde.glb):
// model space nose -Z, right +X, up +Y, metres x 1/1.02 (S = 1.02 -> length 61.5 m); CG at model (y 2.0, z 2.9):
//   body = S * (mx, my - CGY, mz - CGZ)        (body: nose -Z, right +X, up +Y, origin = CG)
// Gear: main bogies (2 x 2 wheels) at model x +-3.565, z 4.36 (axles z 3.43 / 5.29), tires on y -2.63 in the model
// pose (= static); nose gear z -13.11, x 0 (2 wheels, tire bottom -2.22). Nose load ~8 %.
(function () {
  const FS = window.FS || (window.FS = {});
  const S = 1.02, CGY = 2.0, CGZ = 2.9;
  const B = (x, y, z) => [+(x * S).toFixed(3), +((y - CGY) * S).toFixed(3), +((z - CGZ) * S).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, m, part, dig) => [name, ...B(...m), part, dig];
  const box = (a, b) => [a.map((v, k) => Math.min(v, b[k])), a.map((v, k) => Math.max(v, b[k]))];
  // ogival delta panel (both inner and outer): AR 1.83 lift slope, vortex lift, no leading-edge suction (CDi = CL tan a)
  // (effective AR 1.2 for the lift slope: CL ~0.72 at 14 deg AoA like the real approach, geometric AR 1.83)
  const delta = { AR: 1.2, cl0: 0.02, cm0: 0, cd0: 0.0045, stall: 24, incidence: 0, vortex: 0.4, noSuction: 0.85 };

  FS.CONCORDE = {
    name: 'Concorde',
    jet: true,
    airliner: true,
    supersonic: true,
    // reference mass: OEW 78.7 t + 100 pax and bags 11.3 t + fuel 80 t (a typical transatlantic departure is 175-185 t)
    mass: 170000,
    emptyMass: 78700, mtow: 185070, mlw: 111130, maxFuel: 95680, fuelRef: 80000, payload: 11300,
    inertia: [3.3e7, 3.6e7, 3.0e6], // pitch, yaw, roll (kg m^2): long slender body, short span
    // Olympus 593 in two paired nacelles under the wing, thrust line ~1.5 m below the CG (power up -> slight nose up).
    // Each JetSystems engine (left / right) drives the two engines of its side; ffScale = per-engine fuel flow scale.
    engines: [
      { name: 'eng1', pos: B(-5.85, 0.45, 9.0), maxThrust: 140000, ffScale: 9.5 },
      { name: 'eng2', pos: B(-4.65, 0.45, 9.0), maxThrust: 140000, ffScale: 9.5 },
      { name: 'eng3', pos: B(4.65, 0.45, 9.0), maxThrust: 140000, ffScale: 9.5 },
      { name: 'eng4', pos: B(5.85, 0.45, 9.0), maxThrust: 140000, ffScale: 9.5 },
    ],
    // nozzle exits (model) for the visuals / effects
    nozzles: [[-5.85, 0.43, 15.65], [-4.65, 0.43, 15.65], [4.65, 0.43, 15.65], [5.85, 0.43, 15.65]],
    // reheat: armed by sys.state.engine.reheat, lights with the levers at the top of their travel: +21 % thrust
    // (140 -> 169 kN), ~+100 % fuel flow on top of the dry flow
    reheat: { gain: 0.21, ff: 1.0, lever: 0.92, n1: 88, spoolUp: 1.5 },
    // Olympus 593 + variable intake: the intake ramp compression (total pressure recovery ~0.9 at M2, pressure ratio
    // ~7) keeps the thrust up with speed, unlike a fan: SL static 1.0, ~0.94 at 160 kt, ~0.52 at FL280 M0.95,
    // ~0.43 at FL550 M2.0 (~60 kN per engine: just above the M2 cruise drag at 170 t), ~0.36 at FL600 M2.0.
    thrustLapse: (rho, M) => Math.pow(Math.max(rho, 0) / 1.225, 0.75) * (1 - 0.35 * M + 0.45 * M * M),
    maxRPM: 2700,
    // nose / visor lever: UP (visor up), visor DOWN (nose 0), nose 5 deg, nose 12.5 deg
    flapNotches: [0, 1 / 3, 2 / 3, 1],
    flapNames: ['VİZÖR YUKARI', 'VİZÖR AŞAĞI', 'BURUN 5°', 'BURUN 12,5°'],
    flapMaxDeg: 12.5,
    flapTime: 21, // full lever travel: visor ~5 s, nose 0 -> 5 ~7 s, 5 -> 12.5 ~9 s
    flapEffect: { cl: 0, stall: 0, cm: -0.002, cd: 0.0025, curve: false }, // drooped nose: a little drag, no lift
    flapHornAt: 0.9, // gear horn with the nose at 12.5 and gear up (not at 5 deg)
    speedbrake: null,
    gearTransit: 12,
    gearRetractRise: 1.5,
    gearCdA: 4.5, doorCdA: 1.2, gearDragPos: B(0, -0.8, 3.5),
    stabTrim: 0, // elevon trim (the real aircraft trims with fuel transfer, CG 53 -> 59 % in supersonic flight)
    mach: { mcr: 0.95, tuck: 0, stall: 4, wave: { mdd: 0.93, mPeak: 1.15, peak: 0.0095, sup: 0.5 } },
    downwashAR: 1.83,
    munk: [140, 130],
    ref: { area: 358.25, chord: 18.5, span: 25.6 },
    rateDamp: [-3, -0.06, 0],
    groundEffect: { h: 4.7, span: 25, k: 0.5 }, // low-AR delta: ~+15 % lift slope in ground effect (fdm default 1.5 = +46 %)
    steer: { deg: 60, v0: 3, v1: 30 },
    vSpeeds: { vs0: 125, vs: 135, vref: 160, vapp: 165, v1: 165, vr: 195, v2: 220, vmca: 130, vy: 400, vmo: 530, mmo: 2.04, vle: 270, vlo: 270, vfe: [325, 325, 270] },
    // approach assistant: nose 5 on the localizer, 12.5 on the glideslope (visor long down), 12.5 for landing
    approachFlaps: { loc: 2 / 3, gs: 1, final: 1 },
    approachIas: { direct: 250, loc: 210, gs: 170 },
    // the helper of the landing: ~10 deg nose up on the glidepath, a long slow delta (much damping, little trim), the thrust stays
    // on until just above the runway (the drag at 12 deg eats the speed at once)
    approachTune: { flareAgl: 17, idle: 5, flareVs: (h) => -(100 + h * 36), vs: { kp: 0.0025, ki: 0.0006, iMin: 0, iMax: 15, min: -2, max: 15 }, pitch: { kp: 0.07, kd: 0.07, ki: 0.01, trim: 0.1 } },
    startTrim: { takeoff: 0.1, approach: 0.32, cruise: 0.06 },
    takeoffFlap: 2 / 3,
    restHeight: 4.72,
    // captain's seat (left); the cockpit itself is a later pass (placeholder)
    pilotEye: B(-0.44, 2.85, -24.19), // = the FG flight deck captain eye (sim/aircraft/concorde/concordeCockpit.js PIT_EYE)
    modelScale: S, modelCG: [CGZ, CGY],
    minRunway: 2400,
    surfaces: [
      // [0] / [2] inner panels (fm.alpha): centre box + strake + inner wing to the nacelles; outer panels; the elevons
      // are separate trailing-edge surfaces (pitch + roll), the fin carries the two-section rudder
      { name: 'wingLI', part: 'leftWingInner', pos: B(-2.6, 1.3, 0.2), side: -1, area: 118, chord: 22, sweep: 72, dihedral: 0, ...delta },
      { name: 'wingLO', part: 'leftWingOuter', pos: B(-8.3, 0.9, 9.6), side: -1, area: 45, chord: 9.5, sweep: 55, dihedral: 0, ...delta, stall: 22 },
      { name: 'wingRI', part: 'rightWingInner', pos: B(2.6, 1.3, 0.2), side: 1, area: 118, chord: 22, sweep: 72, dihedral: 0, ...delta },
      { name: 'wingRO', part: 'rightWingOuter', pos: B(8.3, 0.9, 9.6), side: 1, area: 45, chord: 9.5, sweep: 55, dihedral: 0, ...delta, stall: 22 },
      // elevons: inner (fuselage .. nacelle) and middle + outer (nacelle .. tip)
      { name: 'elevonLI', part: 'hstab', pos: B(-2.9, 0.95, 14.4), side: 0, area: 7, chord: 1.9, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.004, stall: 24, incidence: 0, sweep: 0, elevator: 1.6, aileron: 0.5 },
      { name: 'elevonRI', part: 'hstab', pos: B(2.9, 0.95, 14.4), side: 0, area: 7, chord: 1.9, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.004, stall: 24, incidence: 0, sweep: 0, elevator: 1.6, aileron: -0.5 },
      { name: 'elevonLO', part: 'hstab', pos: B(-9.0, 0.75, 14.6), side: 0, area: 9, chord: 1.9, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.004, stall: 24, incidence: 0, sweep: 0, elevator: 1.6, aileron: 1.0 },
      { name: 'elevonRO', part: 'hstab', pos: B(9.0, 0.75, 14.6), side: 0, area: 9, chord: 1.9, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.004, stall: 24, incidence: 0, sweep: 0, elevator: 1.6, aileron: -1.0 },
      { name: 'vstab', part: 'vstab', pos: B(0, 5.6, 19.8), side: 0, vertical: true, area: 33.9, chord: 8.5, AR: 1.2, cl0: 0, cm0: 0, cd0: 0.0045, stall: 24, incidence: 0, sweep: 50, rudder: 0.55 },
    ],
    fuselageCdA: [90, 110, 0.8], // side, vertical, frontal (frontal: fuselage friction + nacelles)
    fuselagePos: B(0, 2.2, 0),
    // tire bottom with the struts fully extended; each main "gear" = the 4-wheel bogie of one side
    gear: [
      { name: 'nose', pos: B(0, -2.64, -13.11), k: 2.4e6, c: 1e5, steer: true, radius: 0.46, wheelI: 8,
        oleo: { tireK: 2.4e6, preload: 70000, stroke: 0.4, gamma: 1.3, cc: [40000, 60000], cr: [90000, 50000], kBottom: 2e7 },
        limit: [8e5, 1.2e6], rise: 0.2, fStatic: 140000, stub: B(0, 0.9, -13.1) }, // (the nose let go after touchdown: ~620 kN)
      { name: 'left', pos: B(-3.565, -2.863, 4.36), k: 1.2e7, c: 4e5, brake: true, radius: 0.64, wheelI: 120, brakeTorque: 1.6e5,
        oleo: { tireK: 1.2e7, preload: 385000, stroke: 0.5, gamma: 1.3, cc: [150000, 300000], cr: [430000, 240000], kBottom: 1e8 },
        limit: [3.2e6, 4.6e6], rise: 0.3, fStatic: 7.7e5, stub: B(-3.0, 0.9, 4.36) },
      { name: 'right', pos: B(3.565, -2.863, 4.36), k: 1.2e7, c: 4e5, brake: true, radius: 0.64, wheelI: 120, brakeTorque: 1.6e5,
        oleo: { tireK: 1.2e7, preload: 385000, stroke: 0.5, gamma: 1.3, cc: [150000, 300000], cr: [430000, 240000], kBottom: 1e8 },
        limit: [3.2e6, 4.6e6], rise: 0.3, fStatic: 7.7e5, stub: B(3.0, 0.9, 4.36) },
    ],
    tireFnMax: 1.2e7,
    fuselageCap: [3e7, 1.5e9],
    fireImpact: 2e7,
    wingLoad: [3.0, -1.2, 4.0, -1.8],
    parts: {
      leftWingInner: { mass: 9000, pivot: B(-1.6, 1.0, 2), centroid: B(-3.5, 1.0, 5), bounds: box(B(-6.2, -0.5, -21), B(-1.55, 2.0, 16.5)), cap: 6e6, fcap: 1e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 4500, pivot: B(-6.2, 0.9, 8), centroid: B(-8.6, 0.8, 11), bounds: box(B(-12.3, 0.2, 0), B(-6.2, 1.8, 16.5)), cap: 3e6, fcap: 6e7 },
      rightWingInner: { mass: 9000, pivot: B(1.6, 1.0, 2), centroid: B(3.5, 1.0, 5), bounds: box(B(1.55, -0.5, -21), B(6.2, 2.0, 16.5)), cap: 6e6, fcap: 1e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 4500, pivot: B(6.2, 0.9, 8), centroid: B(8.6, 0.8, 11), bounds: box(B(6.2, 0.2, 0), B(12.3, 1.8, 16.5)), cap: 3e6, fcap: 6e7 },
      // the elevons stand in for the (absent) horizontal tail
      hstab: { mass: 800, pivot: B(0, 0.9, 13.4), centroid: B(0, 0.9, 14.4), bounds: box(B(-12.2, 0.3, 13.4), B(12.2, 1.6, 15.8)), cap: 1e9, fcap: 1e12 },
      vstab: { mass: 1500, pivot: B(0, 3.8, 18), centroid: B(0, 5.6, 20.5), bounds: box(B(-0.4, 3.7, 5.5), B(0.4, 8.6, 24.2)), cap: 3e6, fcap: 5e7 },
    },
    hull: [
      hp('noseTip', [0, 1.38, -31.7], 'fuselage', 0.6), hp('noseChin', [0, 1.05, -28.0], 'fuselage', 0.6),
      hp('bellyF', [0, 0.85, -20], 'fuselage', 0.15), hp('bellyF2', [0, 0.8, -10], 'fuselage', 0.1),
      hp('bellyM', [0, 0.75, 0], 'fuselage', 0.1), hp('bellyM2', [0, 0.7, 8], 'fuselage', 0.1), hp('bellyA', [0, 0.85, 14], 'fuselage', 0.1),
      hp('tail1', [0, 1.1, 18], 'fuselage', 0.1), hp('tailSkid', [0, 1.6, 22.5], 'fuselage', 0.15), hp('tailcone', [0, 2.5, 25], 'fuselage', 0.2),
      hp('tailEnd', [0, 3.3, 28.4], 'fuselage', 0.2),
      hp('roofF', [0, 3.6, -20], 'fuselage', 0.3), hp('roofM', [0, 3.85, 0], 'fuselage', 0.3), hp('roofA', [0, 3.8, 15], 'fuselage', 0.3),
      ['noseStub', ...B(0, 0.9, -13.1), 'noseGear', 1.0],
      hp('finTip', [0, 8.45, 21.5], 'vstab', 0.5),
      ...mirror([
        hp('sideFL', [-1.45, 2.3, -18], 'fuselage', 0.2), hp('sideAL', [-1.45, 2.3, 10], 'fuselage', 0.2),
        hp('nacelleLF', [-5.25, -0.15, 0.5], 'leftWingInner', 0.35), hp('nacelleLA', [-5.25, -0.15, 13.5], 'leftWingInner', 0.3),
        hp('wingRootLEL', [-1.6, 1.2, -18], 'leftWingInner', 0.4), hp('wingMidLEL', [-6.2, 1.1, 0.8], 'leftWingInner', 0.4),
        hp('wingMidTEL', [-6.2, 1.1, 15.4], 'leftWingInner', 0.2),
        hp('wingOutLEL', [-10, 0.8, 7.2], 'leftWingOuter', 0.4), hp('wingOutTEL', [-10, 0.7, 15.0], 'leftWingOuter', 0.2),
        hp('wingTipL', [-12.1, 0.6, 14.6], 'leftWingOuter', 0.4),
        hp('elevonL', [-8, 0.7, 15.4], 'hstab', 0.3),
        ['leftStub', ...B(-3.0, 0.9, 4.36), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, 2.0, -25), 40, 2.0, 15, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(0, 2.3, -14), 130, 2.6, 40, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(0, 2.3, -2), 130, 2.6, 40, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(0, 2.3, 10), 120, 2.6, 40, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(0, 2.6, 20), 50, 2.0, 20, 0.2, 0.005, 'fuselage'],
      ...mirror([
        ['nacelleL', ...B(-5.25, 0.5, 8), 25, 1.3, 12, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(-3.5, 1.0, 5), 60, 0.5, 120, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(-8.6, 0.8, 11), 15, 0.3, 40, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.CONCORDE.toBody = (m) => B(m[0], m[1], m[2]);
})();
