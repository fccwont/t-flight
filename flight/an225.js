// Antonov An-225 Mriya flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.AN225. Civil page heavy cargo jet, same systems as the Learjet / 737 (sim/systems/jet/JetSystems.js:
// with more than two spec engines each of its two simulated engines drives all the engines on its side).
//
// Real aircraft (UR-82060): span 88.4 m, length 84.0 m, height 18.1 m, wing 905 m^2 (AR 8.6, ~30 deg sweep, anhedral),
// empty ~285 t, max fuel ~300 t, payload up to 250 t, MTOW 640 t. 6 x Ivchenko-Progress D-18T, 229.5 kN each.
// Cruise 800 km/h (M0.75), ceiling ~11 km. Take-off run at MTOW ~3500 m; approach ~140-150 kt heavy. Double-slotted
// Fowler flaps, leading-edge slats, spoilers, twin fins on a dihedral-free stabilizer. 32 main wheels in 7 pairs per side
// on individual trailing-link legs (aft 4 pairs steer), 2 x 2 nose wheels on two legs.
//
// Geometry from the visual model (Sketchfab "Antonov An-225 Mriya" by Giallovero, CC-BY-4.0, assets/models/an225.glb):
// model space nose +Z, left +X, up +Y, 1.988 units / m (S = 0.50307); CG at model (z 12.5 ~ 27 % MAC, y -7.0):
//   body = S * (-mx, my - CGY, CGZ - mz)        (body: nose -Z, right +X, up +Y, origin = CG)
// Gear: main bogie axles model z 15.68 .. -4.95 (3.44 apart), x +-8.55, tires on y -18.67 at rest (absorber clip mid
// pose = static); fully extended 0.32 units lower (mains) / 0.65 (nose legs, z 64.10, x +-2.18). Nose load ~12 %.
(function () {
  const FS = window.FS || (window.FS = {});
  const S = 0.50307, CGZ = 12.5, CGY = -7.0;
  const B = (x, y, z) => [+(-x * S).toFixed(3), +((y - CGY) * S).toFixed(3), +((CGZ - z) * S).toFixed(3)];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const hp = (name, m, part, dig) => [name, ...B(...m), part, dig];

  FS.AN225 = {
    name: 'Antonov An-225 Mriya',
    jet: true,
    airliner: true,
    heavy: true,
    // reference mass: empty 285 t + crew 1 t + cargo 44 t + fuel 90 t (a light ferry / outsize-cargo leg: fits the
    // archipelago's 2500-3000 m runways; MTOW 640 t would need ~3500 m)
    mass: 420000,
    emptyMass: 285000, mtow: 640000, mlw: 591700, maxFuel: 300000, fuelRef: 90000, payload: 44000,
    inertia: [6.5e7, 1.3e8, 7.5e7], // pitch, yaw, roll (kg m^2)
    // D-18T under the wing on pylons: thrust line 0.5-1.3 m below the CG -> power up pitches the nose up a little.
    // Each JetSystems engine (left / right) drives the three engines of its side; ffScale = 3 engines' fuel flow.
    engines: [
      { name: 'eng1', pos: B(49.85, -9.5, 11.5), maxThrust: 229500, ffScale: 30 },
      { name: 'eng2', pos: B(35.09, -8.9, 20.4), maxThrust: 229500, ffScale: 30 },
      { name: 'eng3', pos: B(19.68, -8.1, 29.6), maxThrust: 229500, ffScale: 30 },
      { name: 'eng4', pos: B(-19.68, -8.1, 29.6), maxThrust: 229500, ffScale: 30 },
      { name: 'eng5', pos: B(-35.09, -8.9, 20.4), maxThrust: 229500, ffScale: 30 },
      { name: 'eng6', pos: B(-49.85, -9.5, 11.5), maxThrust: 229500, ffScale: 30 },
    ],
    maxRPM: 2700,
    // flaps 0 / 10 / 20 / 30 / 40 deg (double-slotted Fowler, slats with any flap)
    flapNotches: [0, 0.25, 0.5, 0.75, 1],
    flapNames: ['0', '10', '20', '30', '40'],
    flapMaxDeg: 40,
    flapTime: 40,
    flapEffect: { cl: 0.8, stall: -3.0, cm: 0.1, cd: 0.06, curve: true },
    speedbrake: { cd: 0.05, liftDump: 0.6, cm: 0, time: 1.2 },
    gearTransit: 14,
    gearRetractRise: 1.8,
    gearCdA: 14, doorCdA: 4, gearDragPos: [0, -5.0, 0],
    stabTrim: 4,
    mach: { mcr: 0.74, tuck: 0.02, stall: 5 },
    downwashAR: 8.6,
    munk: [1100, 1000],
    ref: { area: 905, chord: 10.2, span: 88.4 },
    rateDamp: [-8, -0.08, 0],
    groundEffect: { h: 7, span: 80, tail: 0.35 },
    steer: { deg: 60, v0: 3, v1: 30 },
    vSpeeds: { vs0: 105, vs: 125, vref: 130, vapp: 140, v1: 132, vr: 140, v2: 150, vmca: 115, vy: 250, vmo: 330, mmo: 0.8, vle: 250, vlo: 230, vfe: [250, 220, 190, 165] },
    approachTune: { flareAgl: 20, locK: [0.03, 0.035], vs: { kp: 0.004, ki: 0.0015, iMin: -6, iMax: 12, min: -8, max: 11 }, flareVs: (h) => -(50 + h * 24), roll: { kp: 0.08, kd: 0.03 } }, // assistant's flare (sim/ui/autopilot.js)
    approachFlaps: { loc: 0.25, gs: 0.75, final: 1 },
    approachIas: { direct: 210, loc: 180, gs: 155 },
    startTrim: { takeoff: -0.1, approach: 0.08, cruise: -0.02 },
    takeoffFlap: 0.5,
    restHeight: 5.87,
    // captain's seat (left), flight deck in the upper nose; the cockpit itself is a later pass (placeholder)
    pilotEye: [-0.62, 2.26, -27.82],
    modelScale: S, modelCG: [CGZ, CGY],
    minRunway: 2400,
    surfaces: [
      // [0] / [2] inner wing panels (fm.alpha): root .. 20 m, Fowler flaps + spoilers. Outer: flaps to 34 m, ailerons.
      { name: 'wingLI', part: 'leftWingInner', pos: [-10.0, 2.6, -4.4], side: -1, area: 260, chord: 12.0, AR: 8.6, cl0: 0.3, cm0: -0.06, cd0: 0.0062, stall: 15, incidence: 0.5, dihedral: -4, sweep: 30, flap: true, spoiler: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-30.0, 1.0, 6.6], side: -1, area: 192.5, chord: 6.8, AR: 8.6, cl0: 0.3, cm0: -0.06, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: -4, sweep: 30, flap: true, spoiler: true, aileron: 0.6 },
      { name: 'wingRI', part: 'rightWingInner', pos: [10.0, 2.6, -4.4], side: 1, area: 260, chord: 12.0, AR: 8.6, cl0: 0.3, cm0: -0.06, cd0: 0.0062, stall: 15, incidence: 0.5, dihedral: -4, sweep: 30, flap: true, spoiler: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: [30.0, 1.0, 6.6], side: 1, area: 192.5, chord: 6.8, AR: 8.6, cl0: 0.3, cm0: -0.06, cd0: 0.0062, stall: 15.5, incidence: -1.0, dihedral: -4, sweep: 30, flap: true, spoiler: true, aileron: -0.6 },
      { name: 'hstab', part: 'hstab', pos: [0, 4.0, 38.0], side: 0, area: 200, chord: 6.5, AR: 5.3, cl0: 0, cm0: 0, cd0: 0.007, stall: 17, incidence: -1.0, sweep: 30, elevator: 0.6, downwash: 0.6 },
      { name: 'vstabL', part: 'vstab', pos: [-14.8, 5.0, 43.0], side: 0, vertical: true, area: 65, chord: 7.5, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 35, rudder: 0.5 },
      { name: 'vstabR', part: 'vstab', pos: [14.8, 5.0, 43.0], side: 0, vertical: true, area: 65, chord: 7.5, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.007, stall: 22, incidence: 0, sweep: 35, rudder: 0.5 },
    ],
    fuselageCdA: [250, 400, 12], // side, vertical, frontal (frontal includes the six nacelles + pylons)
    fuselagePos: [0, -0.5, 0],
    // tire bottom with the struts fully extended; each main "gear" = the 14 wheels of one side (7 trailing-link pairs)
    gear: [
      { name: 'nose', pos: B(0, -19.31, 64.1), k: 4.7e6, c: 2e5, steer: true, radius: 0.66, wheelI: 20,
        oleo: { tireK: 4.7e6, preload: 186000, stroke: 0.55, gamma: 1.3, cc: [150000, 200000], cr: [350000, 170000], kBottom: 6e7 },
        limit: [3.0e6, 4.4e6], rise: 0.3, fStatic: 494000, stub: B(0, -14.0, 64.1) },
      { name: 'left', pos: B(8.55, -18.99, 5.37), k: 3.2e7, c: 1.2e6, brake: true, radius: 0.67, wheelI: 600, brakeTorque: 1.0e6,
        oleo: { tireK: 3.2e7, preload: 1.27e6, stroke: 0.5, gamma: 1.3, cc: [640000, 900000], cr: [1.4e6, 700000], kBottom: 3e8 },
        limit: [1.0e7, 1.45e7], rise: 0.35, fStatic: 1.81e6, stub: B(7.0, -14.5, 5.37) },
      { name: 'right', pos: B(-8.55, -18.99, 5.37), k: 3.2e7, c: 1.2e6, brake: true, radius: 0.67, wheelI: 600, brakeTorque: 1.0e6,
        oleo: { tireK: 3.2e7, preload: 1.27e6, stroke: 0.5, gamma: 1.3, cc: [640000, 900000], cr: [1.4e6, 700000], kBottom: 3e8 },
        limit: [1.0e7, 1.45e7], rise: 0.35, fStatic: 1.81e6, stub: B(-7.0, -14.5, 5.37) },
    ],
    tireFnMax: 3.5e7,
    fuselageCap: [9e7, 4.5e9],
    fireImpact: 5e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0],
    parts: {
      leftWingInner: { mass: 26000, pivot: B(8, -1.0, 22), centroid: B(20, -1.5, 18), bounds: [B(40, -6, 40), B(7.9, 2, -6)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 1.2e7, fcap: 2e8, child: 'leftWingOuter' },
      leftWingOuter: { mass: 12000, pivot: B(40, -3.5, 10), centroid: B(60, -5, 0), bounds: [B(89, -8, 20), B(40, -2, -22)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 5e6, fcap: 1e8 },
      rightWingInner: { mass: 26000, pivot: B(-8, -1.0, 22), centroid: B(-20, -1.5, 18), bounds: [B(-7.9, -6, 40), B(-40, 2, -6)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 1.2e7, fcap: 2e8, child: 'rightWingOuter' },
      rightWingOuter: { mass: 12000, pivot: B(-40, -3.5, 10), centroid: B(-60, -5, 0), bounds: [B(-40, -8, 20), B(-89, -2, -22)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 5e6, fcap: 1e8 },
      hstab: { mass: 7000, pivot: B(0, 1, -56), centroid: B(0, 1.5, -64), bounds: [B(33, -2.5, -55), B(-33, 6, -83)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 2e6, fcap: 3e7 },
      vstab: { mass: 6000, pivot: B(0, 2, -62), centroid: B(0, 8, -72), bounds: [B(33, -5, -58), B(-33, 18, -83)].map((p, i, a) => p.map((v, k) => (i ? Math.max(v, a[0][k]) : Math.min(v, a[1][k])))), cap: 2e6, fcap: 3e7 },
    },
    hull: [
      hp('noseTip', [0, -9.9, 84.0], 'fuselage', 0.6), hp('noseChin', [0, -14.5, 76], 'fuselage', 0.6),
      hp('bellyF', [0, -15.7, 60], 'fuselage', 0.15), hp('bellyF2', [0, -16.6, 40], 'fuselage', 0.1),
      hp('bellyM', [0, -16.8, 20], 'fuselage', 0.1), hp('bellyM2', [0, -16.8, 0], 'fuselage', 0.1), hp('bellyA', [0, -15.8, -18], 'fuselage', 0.1),
      hp('tail1', [0, -14.1, -30], 'fuselage', 0.1), hp('tailSkid', [0, -11.9, -42], 'fuselage', 0.15), hp('tailcone', [0, -7.2, -60], 'fuselage', 0.2),
      hp('tailEnd', [0, -1.6, -78], 'fuselage', 0.2),
      hp('roofF', [0, 0.5, 60], 'fuselage', 0.3), hp('roofM', [0, 0.7, 20], 'fuselage', 0.3), hp('roofA', [0, 0.6, -24], 'fuselage', 0.3),
      ['noseStub', ...B(0, -14.0, 64.1), 'noseGear', 1.0],
      ...mirror([
        hp('sideFL', [7.8, -8, 50], 'fuselage', 0.2), hp('sideAL', [7.6, -8, -15], 'fuselage', 0.2),
        hp('sponsonL', [8.8, -15.5, 5], 'fuselage', 0.1),
        hp('nacelle1L', [19.68, -11.0, 34], 'leftWingInner', 0.35), hp('nacelle2L', [35.09, -11.8, 25], 'leftWingInner', 0.35),
        hp('nacelle3L', [49.85, -12.4, 16], 'leftWingOuter', 0.35),
        hp('wingRootLEL', [9, 0.6, 28], 'leftWingInner', 0.4), hp('wingMidLEL', [40, -3.1, 14.9], 'leftWingInner', 0.4),
        hp('wingMidTEL', [40, -3.1, -3.5], 'leftWingInner', 0.2),
        hp('wingOutLEL', [72, -5.7, -4.6], 'leftWingOuter', 0.4), hp('wingOutTEL', [68, -5.3, -14.4], 'leftWingOuter', 0.2),
        hp('wingTipL', [88, -6.9, -18], 'leftWingOuter', 0.4),
        hp('stabTipL', [31, 2, -80], 'hstab', 0.3), hp('finTipL', [29, 17.6, -78], 'vstab', 0.4), hp('finLowL', [30, -4, -76], 'vstab', 0.3),
        ['leftStub', ...B(7.0, -14.5, 5.37), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -8, 70), 120, 3.5, 40, 1.0, 0.006, 'fuselage'],
      ['cabinF', ...B(0, -8, 40), 600, 4.0, 150, 0.6, 0.005, 'fuselage'],
      ['cabinM', ...B(0, -8, 10), 600, 4.0, 150, 0.4, 0.005, 'fuselage'],
      ['cabinA', ...B(0, -7, -20), 450, 3.8, 130, 0.3, 0.005, 'fuselage'],
      ['aft', ...B(0, -4, -50), 150, 3.0, 60, 0.2, 0.005, 'fuselage'],
      ['hstab', ...B(0, 1.5, -66), 10, 0.3, 100, 0.1, 0.02, 'hstab'],
      ...mirror([
        ['nacelleL', ...B(35, -8.9, 20), 30, 1.5, 15, 0.3, 0.05, 'leftWingInner'],
        ['wingLI', ...B(22, -1.5, 15), 60, 0.6, 120, 0.6, 0.003, 'leftWingInner'],
        ['wingLO', ...B(60, -5, 0), 35, 0.4, 90, 0.4, 0.003, 'leftWingOuter'],
      ]),
    ],
  };
  FS.AN225.toBody = (m) => B(m[0], m[1], m[2]);
})();
