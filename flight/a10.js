// Fairchild Republic A-10A Thunderbolt II "Warthog" flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.A10. Flown through sim/f22/fcs.js (stands for the hydraulic controls + SAS), engines in sim/f22/engine.js
// (2x TF34-GE-100, no afterburner).
//
// Real aircraft: length 16.26 m, span 17.53 m, height 4.47 m, straight wing 47.0 m^2 (AR 6.54, 7 degrees dihedral outside the wheel pods,
// thick cambered NACA 6716 / 6713 section), empty 11321 kg, internal fuel 4853 kg, MTOW 22700 kg, TF34-GE-100 40.3 kN each, 381 kt level at
// sea level without loads, 450 kt never exceed, +7.33 / -3 g, stall about 120 kt, take-off run about 1200 m at full weight.
//
// Geometry from the outside model (assets/models/a10.glb): body = model - (0, 0.1, 7.55). Legs hanging free: nose tire bottom at model
// y -2.353 (31 cm to the right of the middle, the gun lies in the middle), mains -2.41; they give way by up to 0.31 and 0.40 m.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.A10 = {
    name: 'A-10A Thunderbolt II',
    jet: true,
    // empty 11321 + pilot 100 + 1174 rounds (800) + 12 bombs and racks (3070) + pod, 2 missiles, rails (600) + fuel 3800 kg
    mass: 19700,
    emptyMass: 11321, mtow: 22700, maxFuel: 4853, fuelRef: 3800,
    inertia: [110000, 175000, 90000], // pitch, yaw, roll (kg m^2)
    // the engines stand 1.16 m above the middle; their jets are turned up by 9 degrees, which leaves an arm of 0.4 m
    engines: [
      { name: 'left', pos: [-1.47, 0.4, 3.6], maxThrust: 40300 },
      { name: 'right', pos: [1.47, 0.4, 3.6], maxThrust: 40300 },
    ],
    engineData: {
      count: 2, idle: 2300, mil: 40300, max: 40300, ab: false, sfc: 1.05e-5, lapse: 0.85,
      // big fans lose much of their thrust with speed
      ramDry: [[0, 1], [0.1, 0.91], [0.2, 0.835], [0.3, 0.77], [0.4, 0.71], [0.5, 0.66], [0.6, 0.61], [0.8, 0.5]],
      ramAB: [[0, 1], [1, 1]],
      t2Limit: 330, apuName: 'APU', startOrder: [0, 1],
    },
    fcs: { alphaMax: 12.5, onSpeed: 6, gMax: 7.3, gMin: -3, pMax: 130, lift: 4.6, gainPitch: 1.1, gainRoll: 1.1 },
    maxRPM: 2700,
    flapNotches: [0, 1], flapMaxDeg: 20, flapTime: 4,
    flapEffect: { cl: 0.5, stall: 1.5, cm: 0.02, cd: 0.03 },
    // both halves of the ailerons open like a book
    speedbrake: { cd: 0.2, liftDump: 0, cm: 0, time: 1.8 },
    gearTransit: 6, gearRetractRise: 0.7,
    gearCdA: 0.9, doorCdA: 0.25, gearDragPos: [0, -1.5, -0.8],
    stabTrim: 0,
    mach: { mcr: 0.56, tuck: 0, stall: 3, wave: { mdd: 0.62, mPeak: 0.95, peak: 0.09, sup: 0.9 } }, // (a thick wing: drag grows early)
    downwashAR: 6.5,
    munk: [12, 14],
    ref: { area: 47.0, chord: 2.75, span: 17.53 },
    rateDamp: [-6, -0.1, -0.05],
    groundEffect: { h: 2.2, span: 17, k: 0.4 },
    steer: { deg: 45, v0: 4, v1: 38, g: 0.28 },
    vSpeeds: { vs: 118, vref: 135, vr: 130, vlo: 200, vle: 200, vmo: 450, mmo: 0.75 },
    restHeight: 2.3,
    pilotEye: [0, 1.4, -4.4],
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaps. Outer panels: ailerons, which are the air brakes too.
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.2, -0.08, -0.05], side: -1, area: 12.8, chord: 3.05, AR: 6.54, cl0: 0.44, cm0: -0.07, cd0: 0.0105, stall: 12, incidence: -1, dihedral: 2, flap: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-6.3, 0.22, 0.12], side: -1, area: 10.7, chord: 2.35, AR: 6.54, cl0: 0.42, cm0: -0.06, cd0: 0.0105, stall: 13.5, incidence: -1, dihedral: 7, aileron: 0.75, spoiler: true },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.2, -0.08, -0.05], side: 1, area: 12.8, chord: 3.05, AR: 6.54, cl0: 0.44, cm0: -0.07, cd0: 0.0105, stall: 12, incidence: -1, dihedral: 2, flap: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: [6.3, 0.22, 0.12], side: 1, area: 10.7, chord: 2.35, AR: 6.54, cl0: 0.42, cm0: -0.06, cd0: 0.0105, stall: 13.5, incidence: -1, dihedral: 7, aileron: -0.75, spoiler: true },
      { name: 'hstab', part: 'hstab', pos: [0, 0.3, 6.9], side: 0, area: 11.0, chord: 1.95, AR: 3.0, cl0: 0, cm0: 0, cd0: 0.009, stall: 18, incidence: -1, elevator: 0.8, downwash: 0.6 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.95, 6.8], side: 0, vertical: true, area: 7.8, chord: 1.9, AR: 2.2, cl0: 0, cm0: 0, cd0: 0.009, stall: 20, incidence: 0, rudder: 0.7 },
    ],
    // side, vertical, frontal: body, pods, engines, eleven pylons and what hangs on them
    fuselageCdA: [14, 17, 1.75],
    fuselagePos: [0, 0, -0.9],
    gear: [
      // (the real nose leg stands 31 cm to the right of the middle, beside the gun; here it pushes in the middle, or the aircraft would pull to one side)
      { name: 'nose', pos: [0, -2.453, -4.62], k: 230000, c: 21000, steer: true, radius: 0.33, wheelI: 0.8,
        oleo: { tireK: 1.9e6, preload: 11000, stroke: 0.31, gamma: 1.3, cc: [16000, 30000], cr: [38000, 26000], kBottom: 8e6 },
        limit: [420000, 640000], rise: 0.15, fStatic: 24000, stub: [0, -0.5, -4.6] },
      { name: 'left', pos: [-2.68, -2.51, 0.6], k: 600000, c: 50000, brake: true, radius: 0.5, wheelI: 6.5, brakeTorque: 21000,
        oleo: { tireK: 3.4e6, preload: 36000, stroke: 0.4, gamma: 1.3, cc: [30000, 44000], cr: [76000, 40000], kBottom: 1.6e7 },
        limit: [760000, 1120000], rise: 0.2, fStatic: 85000, stub: [-2.68, -0.75, -0.6] },
      { name: 'right', pos: [2.68, -2.51, 0.6], k: 600000, c: 50000, brake: true, radius: 0.5, wheelI: 6.5, brakeTorque: 21000,
        oleo: { tireK: 3.4e6, preload: 36000, stroke: 0.4, gamma: 1.3, cc: [30000, 44000], cr: [76000, 40000], kBottom: 1.6e7 },
        limit: [760000, 1120000], rise: 0.2, fStatic: 85000, stub: [2.68, -0.75, -0.6] },
    ],
    tireFnMax: 1.8e6,
    fuselageCap: [4e6, 2e8],
    fireImpact: 3.4e6, // (titanium tub, foam in the tanks)
    wingLoad: [9.2, -4.4, 13.5, -6.6], // half-wing lift / half reference weight; 7.33 g service limit, the wing carries nearly everything
    parts: {
      leftWingInner: { mass: 950, pivot: [-0.7, -0.1, 0.6], centroid: [-2.4, -0.1, 0.7], bounds: [[-4.3, -0.85, -1.95], [-0.7, 0.2, 2.35]], cap: 190000, fcap: 3.8e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 480, pivot: [-4.3, 0, 0.6], centroid: [-6.3, 0.2, 0.7], bounds: [[-8.95, -0.2, -0.85], [-4.3, 0.7, 2.1]], cap: 95000, fcap: 1.9e6 },
      rightWingInner: { mass: 950, pivot: [0.7, -0.1, 0.6], centroid: [2.4, -0.1, 0.7], bounds: [[0.7, -0.85, -1.95], [4.3, 0.2, 2.35]], cap: 190000, fcap: 3.8e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 480, pivot: [4.3, 0, 0.6], centroid: [6.3, 0.2, 0.7], bounds: [[4.3, -0.2, -0.85], [8.95, 0.7, 2.1]], cap: 95000, fcap: 1.9e6 },
      hstab: { mass: 330, pivot: [0, 0.3, 6.6], centroid: [0, 0.3, 7.3], bounds: [[-3.05, 0.15, 6.35], [3.05, 0.45, 8.4]], cap: 70000, fcap: 1.2e6 },
      vstab: { mass: 260, pivot: [0, 0.3, 6.8], centroid: [0, 1.1, 7.1], bounds: [[-3.05, -0.42, 6.1], [3.05, 2.7, 8.3]], cap: 65000, fcap: 1.1e6 },
    },
    hull: [
      ['noseTip', 0, -0.4, -7.7, 'fuselage', 0.6], ['chin', 0.1, -0.7, -6.0, 'fuselage', 0.3],
      ['bellyF', 0, -0.72, -3.6, 'fuselage', 0.1], ['bellyM', 0, -0.68, 0.4, 'fuselage', 0.1], ['bellyA', 0, -0.5, 3.6, 'fuselage', 0.1],
      ['canopy', 0, 1.84, -4.1, 'fuselage', 0.3], ['spine', 0, 1.4, -1.4, 'fuselage', 0.3], ['spineA', 0, 1.1, 4.0, 'fuselage', 0.2],
      ['tailCone', 0, 0.35, 8.5, 'fuselage', 0.3], ['noseStub', 0.31, -0.5, -4.6, 'noseGear', 1.0],
      ...mirror([
        // with the gear up the main wheels stand out of their pods: the aircraft may be put down on them
        ['podL', -2.68, -1.08, -1.1, 'leftWingInner', 0.08], ['podLA', -2.6, -0.6, 1.4, 'leftWingInner', 0.2],
        ['engineTopL', -1.47, 1.94, 3.0, 'fuselage', 0.3], ['engineL', -2.23, 1.1, 3.4, 'fuselage', 0.3],
        ['wingLRoot', -1.3, -0.3, -0.8, 'leftWingInner', 0.3], ['wingLTE', -2.6, -0.25, 2.3, 'leftWingInner', 0.2],
        ['tipL', -8.9, 0.5, 0.6, 'leftWingOuter', 0.5], ['tipLA', -8.0, 0.35, 2.0, 'leftWingOuter', 0.3],
        ['hstabL', -2.8, 0.3, 8.2, 'hstab', 0.3], ['finTipL', -2.9, 2.65, 7.3, 'vstab', 0.5], ['finFootL', -2.95, -0.39, 6.7, 'vstab', 0.4],
        ['leftStub', -2.68, -0.75, -0.6, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0.1, -6.2, 2.4, 0.7, 1.6, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.3, -4.2, 4.0, 0.8, 2.8, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, 0.2, -1.4, 6.5, 0.8, 4.5, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, 0.25, 2.2, 6.0, 0.7, 4.5, 0.1, 0.012, 'fuselage'],
      ['tail', 0, 0.4, 5.8, 3.0, 0.5, 3.0, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.6, -0.1, 0.6, 4.2, 0.3, 10, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -6.2, 0.2, 0.7, 1.8, 0.2, 9, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
  };
})();
