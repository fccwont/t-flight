// Bombardier (Gates) Learjet 35A flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.LJ35. See sim/CONTRACT.md "Learjet 35A (second aircraft)".
//
// Real aircraft: 2x Garrett TFE731-2 (3500 lbf / 15.57 kN each), MTOW 8300 kg (18,300 lb), empty ~4590 kg,
// wing 23.5 m^2, span 12.04 m (over tip tanks), length 14.83 m, Vmo 350 KIAS / Mmo 0.81, ceiling FL450,
// flaps 0/8/20/40, spoilers, thrust reversers. Typical: Vref ~125 kt, Vs0 ~95 kt, V1/Vr ~115-125 kt,
// initial climb ~4300 fpm, cruise ~450 KTAS at FL410.
//
// Geometry comes from the visual model (_shots/lj35src/scene.gltf, Sketchfab "Bombardier Learjet 35A" by
// mudkipz321, CC-BY-4.0). Model space: Y up, nose -X, left wing +Z. Body (FDM) frame: nose -Z, right +X, up +Y,
// origin = CG. body = offset + RotY(-90 deg) * model  ->  body = (-mz + ox, my + oy, mx + oz).
// CG chosen at model (x -5.00, y 2.20) = 23 % MAC (MAC 2.34 m, LE of MAC at model x -5.54).
//
// glTF animation (one clip, 20.8 s) is a LANDING sequence, not a retraction: t = 0 gear UP (tires stowed flat in
// the wing roots / nose bay, doors closed); gear doors open 0-2.5 s; gear extends 2.1-7.1 s (struts fully
// extended: main tire bottom y 0.780, nose 0.838 = spec.gear contact points below); doors close by 9.9 s; main
// struts squat 10.0-10.42 s (0.143 m) and the nose strut 11.0-11.4 s (0.103 m) = static parked pose (main tire
// bottom y 0.923, nose 0.941), which is exactly where the oleos below settle at the reference mass. Flaps
// ("Flap L/R Pivot") deploy 0-3 s and retract 17-20 s. The un-animated rest pose of the file is NOT a valid gear
// state (half-rotated main legs with tires at y 1.39 / 1.2 m track): always drive the gear from the clip.
(function () {
  const FS = window.FS || (window.FS = {});

  // model -> body helper (also published for the visuals as FS.LJ35.toBody)
  const OFF = [0, -2.2, 5.0];
  const toBody = (m) => [-m[2] + OFF[0], m[1] + OFF[1], m[0] + OFF[2]];

  // mirror helper for left/right pairs: [name, x, y, z, ...rest] -> adds the right-hand copy (x -> -x, left -> right)
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.LJ35 = {
    name: 'Learjet 35A',
    jet: true,
    // reference mass: empty 4590 + crew/pax/bags 410 + fuel 2000 kg. JetSystems: fm.massDelta = fuelKg - fuelRef (+ payload changes)
    mass: 7000,
    emptyMass: 4590, mtow: 8300, mlw: 6940, maxFuel: 2810, fuelRef: 2000,
    // pitch, yaw, roll (kg m^2): radii of gyration of a tip-tank business jet (half-full tip tanks)
    inertia: [38000, 72000, 30000],
    // 2x TFE731-2 on the rear fuselage: thrust line 0.53 m above the CG -> power up pitches the nose down a little
    engines: [
      { name: 'left', pos: [-1.235, 0.53, 1.95], maxThrust: 15570 },
      { name: 'right', pos: [1.235, 0.53, 1.95], maxThrust: 15570 },
    ],
    maxRPM: 2700, // only for gauges that expect it (rpm = N1 % x 27)
    flapNotches: [0, 0.2, 0.5, 1], // 0, 8, 20, 40 degrees
    flapMaxDeg: 40,
    flapTime: 10, // s for the full 0 -> 40 travel
    // spec-driven flaps (inner wing panels): dCL at full flap, stall AoA loss (deg), nose-down cm, profile drag.
    // curve: lift ~ sin(flap * 90 deg) (flaps 8/20 = mostly lift), drag ~ flap^2 (flaps 40 = drag)
    flapEffect: { cl: 0.88, stall: 2.0, cm: 0.06, cd: 0.1, curve: true },
    // spoilers on the inner panels (speedbrake in flight, lift dump on the ground)
    speedbrake: { cd: 0.04, liftDump: 0.25, cm: 0, time: 1.5 },
    gearTransit: 7, // s (contract); gear only moves while fm.hydraulics !== false
    gearRetractRise: 0.55, // m the tire rises into the well as gearPos -> 0 (collapse check of a gear in transit)
    gearCdA: 0.45, doorCdA: 0.25, gearDragPos: [0, -1.0, -0.4],
    stabTrim: 6.5, // deg of stab incidence per unit trim (trim + = nose up); elevator keeps its full travel
    // compressibility: Mcrit of the wing at CL 0 (falls 0.1 per unit CL), Mach tuck (wing cm), high-Mach stall AoA loss (deg)
    mach: { mcr: 0.715, tuck: 0.03, stall: 7 },
    downwashAR: 6.2, // T-tail downwash = surface.downwash * 2 CL / (pi AR)
    munk: [13.5, 12], // fuselage + nacelle destabilising moments (N m per Pa per sin 2 alpha / 2 beta)
    ref: { area: 23.5, chord: 2.34, span: 12.04 }, // reference wing area, MAC, span
    rateDamp: [-5, -0.05, 0], // extra Cmq (downwash lag), Cnr (fuselage / nacelles), Clp
    groundEffect: { h: 1.42, span: 10, tail: 0.35 },
    steer: { deg: 25, v0: 4, v1: 40 }, // nose wheel steering through the pedals: deg, full below v0, none above v1 (m/s)
    vSpeeds: { vs0: 95, vs: 105, vref: 125, vapp: 135, v1: 115, vr: 120, v2: 128, vmca: 96, vy: 250, vmo: 350, mmo: 0.81, vle: 260, vlo: 200, vfe: [250, 200, 150] },
    approachTune: { flareAgl: 9, vs: { kp: 0.01, ki: 0.003, iMin: -6, iMax: 11, min: -8, max: 11 }, flareVs: (h) => -(45 + h * 36) }, // assistant's flare (sim/ui/autopilot.js)
    // start trims for main.js (stab trim units, see stabTrim)
    startTrim: { takeoff: 0.35, approach: 0.1, cruise: -0.1 },
    restHeight: 1.277, // CG height above the ground when parked at the reference mass (struts at static compression)
    pilotEye: [-0.29, 0.52, -4.78], // left seat (model x -9.78, y 2.72, z +0.29)
    modelToBody: { rotY: -Math.PI / 2, scale: 1, offset: OFF },
    modelAnim: {
      gearUpT: 0, gearDoorsOpenT: 2.5, gearDownT: 7.1, gearDoorsClosedT: 9.9,
      mainSquat: { t0: 10.0, t1: 10.42, stroke: 0.143 }, noseSquat: { t0: 11.0, t1: 11.4, stroke: 0.103 },
      flapsDownT: 3.0, flapsDeg: 42.5, flapsUpT: [17, 20], cabinDoorT: [13.8, 17.5],
    },
    surfaces: [
      // order matters: [0] and [2] are the inner wing panels (fm.alpha). pos = aerodynamic centre (body m).
      // Wing: LE sweep 14 deg (c/4 ~10 deg), straight TE, root chord 2.92, tip 1.63; tip tanks act as end plates (AR 6.6 eff.)
      { name: 'wingLI', part: 'leftWingInner', pos: [-1.43, -0.33, -0.153], side: -1, area: 7.38, chord: 2.58, AR: 6.6, cl0: 0.22, cm0: -0.03, cd0: 0.0065, stall: 15, incidence: 0.8, dihedral: 3.5, sweep: 10, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.13, -0.22, 0.373], side: -1, area: 4.36, chord: 1.93, AR: 6.6, cl0: 0.22, cm0: -0.03, cd0: 0.0065, stall: 15.5, incidence: -1.2, dihedral: 3.5, sweep: 10, aileron: 0.5 },
      { name: 'wingRI', part: 'rightWingInner', pos: [1.43, -0.33, -0.153], side: 1, area: 7.38, chord: 2.58, AR: 6.6, cl0: 0.22, cm0: -0.03, cd0: 0.0065, stall: 15, incidence: 0.8, dihedral: 3.5, sweep: 10, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.13, -0.22, 0.373], side: 1, area: 4.36, chord: 1.93, AR: 6.6, cl0: 0.22, cm0: -0.03, cd0: 0.0065, stall: 15.5, incidence: -1.2, dihedral: 3.5, sweep: 10, aileron: -0.5 },
      // T-tail stabilizer (span 4.58 m, LE sweep 31 deg) on top of the fin, trimmable; elevator = "Tail Aileron L/R"
      { name: 'hstab', part: 'hstab', pos: [0, 2.28, 6.51], side: 0, area: 5.4, chord: 1.3, AR: 3.9, cl0: 0, cm0: 0, cd0: 0.0075, stall: 17, incidence: -0.5, sweep: 28, elevator: 0.6, downwash: 0.6 },
      // fin + rudder + dorsal / ventral fins (end-plated by the T-tail)
      { name: 'vstab', part: 'vstab', pos: [0, 1.7, 5.15], side: 0, vertical: true, area: 3.5, chord: 2.3, AR: 1.6, cl0: 0, cm0: 0, cd0: 0.0075, stall: 22, incidence: 0, sweep: 35, rudder: 0.55 },
    ],
    // fuselage + nacelles + pylons + tip tanks + interference: side, vertical, frontal CdA (m^2), acting at fuselagePos
    fuselageCdA: [3.0, 3.0, 0.52],
    fuselagePos: [0, 0.12, 0],
    // Landing gear (all oleo-pneumatic, retractable). pos = tire bottom with the strut fully extended (= the clip at
    // 7.1-9.9 s through modelToBody). Oleo statics at the reference mass: mains 0.143 m, nose 0.103 m (= the clip's
    // squat). Mains are dual wheels (modelled as one tire per side, x = centre of the pair).
    gear: [
      { name: 'nose', pos: [0, -1.362, -5.847], k: 90000, c: 9000, steer: true, radius: 0.195, wheelI: 0.25,
        oleo: { tireK: 4e5, preload: 2728, stroke: 0.25, gamma: 1.3, cc: [3000, 5000], cr: [9000, 5000], kBottom: 2e6 },
        limit: [70000, 100000], rise: 0.1, fStatic: 5130, stub: [0, -0.64, -5.85] },
      { name: 'left', pos: [-1.175, -1.42, 0.472], k: 300000, c: 20000, brake: true, radius: 0.23, wheelI: 1.2, brakeTorque: 3800,
        oleo: { tireK: 1.2e6, preload: 12579, stroke: 0.26, gamma: 1.3, cc: [6000, 12000], cr: [18000, 10000], kBottom: 5e6 },
        limit: [190000, 280000], rise: 0.15, fStatic: 31770, stub: [-1.1, -0.62, 0.47] },
      { name: 'right', pos: [1.175, -1.42, 0.472], k: 300000, c: 20000, brake: true, radius: 0.23, wheelI: 1.2, brakeTorque: 3800,
        oleo: { tireK: 1.2e6, preload: 12579, stroke: 0.26, gamma: 1.3, cc: [6000, 12000], cr: [18000, 10000], kBottom: 5e6 },
        limit: [190000, 280000], rise: 0.15, fStatic: 31770, stub: [1.1, -0.62, 0.47] },
    ],
    tireFnMax: 6e5,
    // damage scaling for a 7-tonne airframe
    fuselageCap: [1.2e6, 6e7], // impact / scrape energy (J) that destroys the fuselage (a gear-up landing costs ~20 %)
    fireImpact: 9e5,
    wingLoad: [3.6, -1.6, 5.2, -2.3], // half-wing lift / half reference weight: damage +/-, tear off +/-
    // Structural parts (body coords). Inner wing = root to the end of the flaps (|x| 3.1), outer = to the tip tank.
    // T-tail: losing the fin takes the stabilizer with it.
    parts: {
      leftWingInner: { mass: 260, pivot: [-0.85, -0.45, 0.4], centroid: [-1.9, -0.36, 0.45], bounds: [[-3.1, -0.52, -1.03], [-0.83, -0.17, 1.76]], cap: 45000, fcap: 9e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 230, pivot: [-3.1, -0.36, 0.6], centroid: [-4.6, -0.25, 0.65], bounds: [[-6.0, -0.47, -1.83], [-3.1, 0.16, 2.65]], cap: 22000, fcap: 4.5e5 },
      rightWingInner: { mass: 260, pivot: [0.85, -0.45, 0.4], centroid: [1.9, -0.36, 0.45], bounds: [[0.83, -0.52, -1.03], [3.1, -0.17, 1.76]], cap: 45000, fcap: 9e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 230, pivot: [3.1, -0.36, 0.6], centroid: [4.6, -0.25, 0.65], bounds: [[3.1, -0.47, -1.83], [6.0, 0.16, 2.65]], cap: 22000, fcap: 4.5e5 },
      hstab: { mass: 70, pivot: [0, 2.24, 6.3], centroid: [0, 2.28, 6.95], bounds: [[-2.29, 2.19, 5.62], [2.29, 2.37, 8.01]], cap: 14000, fcap: 2.5e5 },
      vstab: { mass: 90, pivot: [0, 0.8, 5.0], centroid: [0, 1.6, 5.7], bounds: [[-0.13, 0.77, 2.71], [0.13, 2.54, 7.33]], cap: 18000, fcap: 3e5, child: 'hstab' },
    },
    // Metal contact points [name, x, y, z, part, dig]. Names starting with "tail" flag tail scrapes. No prop hardpoint.
    hull: [
      ['noseTip', 0, -0.33, -7.55, 'fuselage', 0.6], ['noseChin', 0, -0.62, -6.6, 'fuselage', 0.6],
      ['bellyF', 0, -0.655, -4.0, 'fuselage', 0.15],
      ['bellyM', 0, -0.69, -0.5, 'fuselage', 0.1], ['bellyA', 0, -0.56, 1.5, 'fuselage', 0.1],
      ['tailcone1', 0, -0.39, 2.5, 'fuselage', 0.1], ['tailcone2', 0, -0.18, 3.5, 'fuselage', 0.15],
      ['tailSkid', 0, 0.02, 4.2, 'fuselage', 0.2], ['tailEnd', 0, 0.4, 6.8, 'fuselage', 0.2],
      ['roofF', 0, 0.9, -4.5, 'fuselage', 0.3], ['roofCockpit', 0, 0.85, -5.6, 'fuselage', 0.3], ['roofA', 0, 0.9, 0.5, 'fuselage', 0.3],
      ['aftTop', 0, 0.85, 3.5, 'fuselage', 0.2],
      ['noseStub', 0, -0.64, -5.85, 'noseGear', 1.0],
      ...mirror([
        ['bellyFL', -0.5, -0.47, -3.0, 'fuselage', 0.15], ['bellyML', -0.55, -0.66, 0.2, 'fuselage', 0.1],
        ['sideFL', -0.83, 0.12, -4.0, 'fuselage', 0.2], ['sideAL', -0.66, 0.12, 1.5, 'fuselage', 0.2],
        ['nacelleL', -1.235, 0.0, 1.5, 'fuselage', 0.3], ['nacelleLO', -1.69, 0.53, 1.6, 'fuselage', 0.3],
        ['wingLRootLE', -0.9, -0.47, -0.93, 'leftWingInner', 0.4], ['wingLMidLE', -3.0, -0.37, -0.4, 'leftWingInner', 0.4],
        ['wingLMidTE', -3.0, -0.33, 1.75, 'leftWingInner', 0.2],
        ['tipTankLF', -5.62, -0.25, -1.6, 'leftWingOuter', 0.5], ['tipTankLB', -5.62, -0.465, 0.4, 'leftWingOuter', 0.3],
        ['tipTankLA', -5.62, -0.3, 2.4, 'leftWingOuter', 0.3], ['tipTankLO', -5.95, -0.15, 0.4, 'leftWingOuter', 0.4],
        ['hstabL', -2.25, 2.28, 7.4, 'hstab', 0.3],
        ['leftStub', -1.1, -0.62, 0.47, 'leftGear', 0.5],
      ]),
      ['finTip', 0, 2.5, 6.2, 'vstab', 0.5],
    ],
    // Buoyant volumes [name, x, y, z, volume m^3, half height, vertical CdA, horizontal CdA, flooding 1/s, part]
    floats: [
      ['nose', 0, -0.3, -6.5, 1.5, 0.55, 1.2, 0.35, 0.01, 'fuselage'],
      ['cabinF', 0, 0.125, -3.8, 5.8, 0.78, 3.8, 0.2, 0.012, 'fuselage'],
      ['cabinA', 0, 0.125, -0.8, 5.2, 0.76, 3.6, 0.1, 0.012, 'fuselage'],
      ['aft', 0, 0.3, 2.2, 3.0, 0.62, 2.6, 0.06, 0.01, 'fuselage'],
      ['tailcone', 0, 0.55, 4.6, 0.9, 0.4, 1.2, 0.04, 0.01, 'fuselage'],
      ['hstab', 0, 2.28, 6.9, 0.25, 0.08, 5.4, 0.05, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', -1.235, 0.53, 1.95, 0.6, 0.5, 0.8, 0.05, 0.05, 'fuselage'],
        ['wingLI', -1.95, -0.33, 0.45, 1.2, 0.13, 6.5, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -4.2, -0.22, 0.7, 0.45, 0.09, 3.6, 0.1, 0.004, 'leftWingOuter'],
        ['tipL', -5.62, -0.16, 0.4, 0.9, 0.31, 1.4, 0.08, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.LJ35.toBody = toBody;
})();
