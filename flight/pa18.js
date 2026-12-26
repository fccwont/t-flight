// Piper PA-18-150 Super Cub flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.PA18.
//
// Owner's Handbook figures at 794 kg (1750 lb): Lycoming O-320 150 hp / 2700 rpm, fixed-pitch propeller 74 in, span 10.73 m,
// length 6.88 m, height 2.02 m, wing 16.58 m^2, 36 US gal, Vne 153 mph (133 kt), stall 47 mph clean / 43 mph full flap
// (41 / 37 kt), max level speed 130 mph (113 kt), cruise 115 mph (100 kt) at 75 %, climb 960 ft/min, ceiling 19,000 ft,
// take-off run 200 ft (61 m) with flaps, 50 ft in 500 ft (152 m), landing roll 350 ft (107 m).
// Estimated here: inertias, CG height, control powers, gear spring rates.
//
// Taildragger: gear[0] is the steerable tail wheel (behind the CG, spec.steer.deg negative: it turns against the rudder),
// the main wheels stand ahead of the CG; on the ground the aircraft rests at restPitch.
// Geometry = assets/models/pa18.glb in the FlightGear frame (x aft, y right, z up): body = (y, z - CGZ, x - CGX).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -1.55, CGZ = 0;
  const B = (y, z, x) => [y, z - CGZ, x - CGX];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.15, 0.6, 0] : [side * 3.6, 0.63, 0], area: inner ? 3.55 : 4.74, chord: 1.6, AR: 6.94,
    cl0: 0.38, cm0: -0.05, cd0: 0.0095, stall: inner ? 14.6 : 16.2, incidence: inner ? 1.2 : 0, dihedral: 1.2, sweep: 0,
    ...(inner ? { flap: true } : { aileron: -side * 0.85 }),
  });
  const main = (name, s) => ({ name, pos: [s * 0.887, -1.352 - 0.088 - CGZ, -1.893 - CGX], k: 36000, c: 1500, brake: true, radius: 0.227, wheelI: 0.22, brakeTorque: 160,
    spring: { k: 34000, k3: 3e5, c: 1500, hyst: 0.24 }, limit: [15500, 24000], rise: 0.1, fStatic: 3600, stub: B(s * 0.35, -0.6, -1.89) });

  FS.PA18 = {
    name: 'Piper PA-18 Super Cub', jet: true, turboprop: { torque: 0.2, pFactor: 0.05, inertia: 0.75 }, propDiameter: 1.88, propHub: B(0, -0.071, -3.378),
    mass: 740, emptyMass: 446, mtow: 794, mlw: 794, maxFuel: 98, fuelRef: 80,
    inertia: [1500, 2450, 1500], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: B(0, -0.071, -3.3), maxThrust: 2700,
      piston: { hp: 150, rpmMax: 2700, D: 1.88, idleMap: 11, ffMax: 72, phiFull: 1.35, cp0: 0.057, J0: 0.95, jExp: 3.5, eta0: 0.68, eta1: 0.77, etaV: 50, etaExp: 1.2, windCda: 0.3, oilMax: 75, crank: 120, carb: true } }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2700, volts: 14, lowFuelGal: 6,
    manualFlaps: true, noAutopilot: true, mechGauges: true, noStallHorn: true, noGyros: true, taildragger: true, stick: true,
    flapNotches: [0, 0.42, 0.72, 1], flapMaxDeg: 50, flapTime: 1.6, flapNames: ['UP', '21°', '36°', '50°'],
    approachFlaps: { loc: 0, gs: 0.42, final: 0.72 }, approachIas: { direct: 75, loc: 70, gs: 58 },
    approachTune: { flareAgl: 7, brakeBelow: 28, brake: 0.42, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 26) },
    flapEffect: { cl: 0.95, stall: 2.0, cm: 0.33, cd: 0.085, curve: true },
    noSpeedbrake: true, noReverse: true, fixedGear: true,
    gearCdA: 0.13, gearDragPos: [0, -0.9, -0.34],
    stabTrim: 5,
    mach: { mcr: 0.6, tuck: 0, stall: 2 },
    downwashAR: 6.94, munk: [1.1, 1.3],
    ref: { area: 16.58, chord: 1.6, span: 10.73 }, cd0Est: 0.042,
    rateDamp: [-3, -0.05, 0],
    groundEffect: { h: 1.9, span: 9.6, tail: 0.35 },
    steer: { deg: -36, v0: 2, v1: 26 },
    vSpeeds: { vs0: 37, vs: 41, vref: 52, vapp: 58, v1: 38, vr: 38, v2: 50, vy: 65, vx: 48, vmo: 133, vno: 105, mmo: 0.3, vle: 133, vlo: 133, vfe: [74, 74, 74], vg: 60, va: 83 },
    startTrim: { takeoff: 0, approach: 0.1, cruise: 0 },
    air: { alt: 3000, ias: 85 },
    minRunway: 250,
    restHeight: 1.2536, restPitch: 12.07,
    pilotEye: B(0, 0.42, -1.56),
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.29, 4.3], side: 0, area: 2.55, chord: 0.9, AR: 3.3, cl0: 0, cm0: 0, cd0: 0.0095, stall: 18, incidence: -0.9, sweep: 5, elevator: 0.72, downwash: 0.7, propwash: 0.45 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.6, 4.5], side: 0, vertical: true, area: 1.12, chord: 0.9, AR: 1.6, cl0: 0, cm0: 0, cd0: 0.0095, stall: 22, incidence: 0, sweep: 25, rudder: 0.7, propwash: 0.55 },
    ],
    fuselageCdA: [2.6, 2.3, 0.305], fuselagePos: [0, 0.1, 0.5],
    // tyre bottoms with the bungees unloaded; the static sag puts them on the model's parked pose
    gear: [
      { name: 'nose', pos: [0, -0.264 - 0.055 - CGZ, 3.203 - CGX], k: 14000, c: 500, steer: true, radius: 0.078, wheelI: 0.004,
        spring: { k: 14000, k3: 4e5, c: 420, hyst: 0.2 }, limit: [7000, 11000], rise: 0.05, fStatic: 650, stub: B(0, 0, 2.8) },
      main('left', -1), main('right', 1),
    ],
    tireFnMax: 6e4,
    fuselageCap: [1.4e5, 6e6], fireImpact: 1.6e5,
    wingLoad: [4.6, -2.2, 6.4, -3.2],
    parts: {
      leftWingInner: { mass: 32, pivot: B(-0.38, 0.6, -1.15), centroid: B(-1.2, 0.62, -1.2), bounds: [B(-2.1, 0.5, -1.96), B(-0.38, 0.76, -0.35)], cap: 8000, fcap: 1.4e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 28, pivot: B(-2.1, 0.62, -1.15), centroid: B(-3.6, 0.64, -1.2), bounds: [B(-5.36, 0.55, -1.96), B(-2.1, 0.76, -0.35)], cap: 4500, fcap: 8e4 },
      rightWingInner: { mass: 32, pivot: B(0.38, 0.6, -1.15), centroid: B(1.2, 0.62, -1.2), bounds: [B(0.38, 0.5, -1.96), B(2.1, 0.76, -0.35)], cap: 8000, fcap: 1.4e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 28, pivot: B(2.1, 0.62, -1.15), centroid: B(3.6, 0.64, -1.2), bounds: [B(2.1, 0.55, -1.96), B(5.36, 0.76, -0.35)], cap: 4500, fcap: 8e4 },
      hstab: { mass: 9, pivot: B(0, 0.29, 2.6), centroid: B(0, 0.29, 2.85), bounds: [B(-1.45, 0.25, 2.35), B(1.45, 0.33, 3.33)], cap: 2400, fcap: 4e4 },
      vstab: { mass: 7, pivot: B(0, 0.3, 2.8), centroid: B(0, 0.75, 2.95), bounds: [B(-0.05, 0.0, 2.3), B(0.05, 1.35, 3.43)], cap: 2400, fcap: 4e4 },
    },
    hull: [
      ['noseTip', ...B(0, -0.071, -3.5), 'fuselage', 0.5], ['noseChin', ...B(0, -0.55, -3.0), 'fuselage', 0.6], ['bellyF', ...B(0, -0.6, -2.2), 'fuselage', 0.15],
      ['bellyM', ...B(0, -0.55, -0.8), 'fuselage', 0.1], ['bellyA', ...B(0, -0.32, 1.2), 'fuselage', 0.1], ['tailEnd', ...B(0, 0.0, 3.35), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 0.76, -1.6), 'fuselage', 0.3], ['roofA', ...B(0, 0.7, -0.1), 'fuselage', 0.3], ['finTop', ...B(0, 1.34, 3.1), 'vstab', 0.5], ['noseStub', ...B(0, -0.08, 3.0), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.38, 0, -1.8), 'fuselage', 0.2], ['sideAL', ...B(-0.3, 0, 0.6), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.45, 0.62, -1.93), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-2.08, 0.62, -1.93), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-2.08, 0.57, -0.36), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-5.1, 0.66, -1.7), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-5.1, 0.63, -0.6), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.43, 0.29, 2.85), 'hstab', 0.3], ['leftStub', ...B(-0.45, -0.68, -1.89), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -0.1, -2.7), 0.35, 0.3, 0.6, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, 0, -1.7), 0.8, 0.5, 1.2, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, 0, -0.5), 0.8, 0.5, 1.4, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, 0.05, 1.0), 0.3, 0.3, 1.2, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, 0.1, 2.6), 0.06, 0.15, 0.5, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 0.29, 2.85), 0.05, 0.04, 1.4, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-1.2, 0.62, -1.2), 0.35, 0.1, 1.7, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-3.6, 0.65, -1.2), 0.6, 0.1, 3.2, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
