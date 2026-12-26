// Grob G 120TP-A flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.G120TP.
//
// Type certificate (EASA.A.565 / UK.TC.A.00138): Rolls-Royce 250-B17F, 450 SHP take-off / 380 SHP continuous, MTV-5-1 five-blade
// propeller 2.10 m at 2030 rpm (clockwise), span 10.31 m, length 8.42 m, height 2.64 m, wing 13.52 m^2, MTOW 1440 kg aerobatic /
// 1515 kg utility, load factors +6 / -4 g aerobatic, Vmo 235 KCAS, Vo 162, Vfe 150 / 113, Vle / Vlo 180 (retract 135), ceiling
// 25,000 ft, fuel 341 L usable. Grob: Vs0 57, max cruise 205 KTAS SL / 226 KTAS 10,000 ft, climb 2800 ft/min, take-off 395 m and
// landing 480 m over 50 ft. Flight International test (2011): clean stall 72 kt, full-flap ~60 kt with some wing drop, roll rate
// 75-80 deg/s at 160 kt, spin entry at 80 kt, recovery in one turn, 3 turns = 2500 ft.
// Estimated here: inertias, CG height, control powers, flap angle, gear transit time, vy / glide.
//
// Geometry = assets/models/g120tp.glb: station frame x right, Y up from the parked ground line, s aft; body = (x, Y - CGY, s - CGS).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGS = 2.89, CGY = 1.09;
  const B = (x, Y, s) => [x, Y - CGY, s - CGS];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.42, -0.27, -0.02] : [side * 3.78, -0.16, -0.06], area: inner ? 4.1 : 2.66, chord: inner ? 1.45 : 1.08, AR: 7.86,
    cl0: 0.14, cm0: -0.02, cd0: 0.0072, stall: inner ? 10.4 : 11.4, incidence: inner ? 1.6 : 0.2, dihedral: 4.2, sweep: 1,
    ...(inner ? { flap: true } : { aileron: -side * 0.88 }),
  });
  FS.G120TP = {
    name: 'Grob G 120TP', jet: true, turboprop: { torque: 0.55, pFactor: 0.07, inertia: 2.4 }, propDiameter: 2.1, propHub: B(0, 1.3, 0.335),
    mass: 1420, emptyMass: 1095, mtow: 1440, mlw: 1440, maxFuel: 275, fuelRef: 160,
    inertia: [3300, 4700, 2150], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: [0, 0.21, -2.5], maxThrust: 7000, ffScale: 1 }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2030,
    flapNotches: [0, 0.5, 1], flapMaxDeg: 40, flapTime: 7,
    flapEffect: { cl: 1.12, stall: 0.8, cm: 0.39, cd: 0.075, curve: true },
    speedbrake: { cd: 0, liftDump: 0, cm: 0, time: 1 }, noSpeedbrake: true,
    gearTransit: 7, gearRetractRise: 0.5, gearCdA: 0.16, doorCdA: 0.05, gearDragPos: [0, -0.6, 0],
    stabTrim: 5,
    mach: { mcr: 0.62, tuck: 0, stall: 2 },
    downwashAR: 7.86, munk: [1.2, 1.5],
    ref: { area: 13.52, chord: 1.385, span: 10.31 },
    rateDamp: [-5, -0.05, 0],
    groundEffect: { h: 1.09, span: 9, tail: 0.35 },
    steer: { deg: 25, v0: 3, v1: 26 },
    stallWarnMargin: 1.4,
    spin: { rate: 2.4, alpha: 38, ias: 43 }, // rad/s about the flight path, deg, m/s
    vSpeeds: { vs0: 57, vs: 72, vref: 80, vapp: 85, v1: 72, vr: 75, v2: 85, vy: 110, vmo: 235, mmo: 0.45, vle: 180, vlo: 180, vfe: [150, 150, 113], vg: 100 },
    approachTune: { flareAgl: 7, vs: { kp: 0.012, ki: 0.004, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 34) }, // assistant's flare (sim/ui/autopilot.js)
    startTrim: { takeoff: 0.1, approach: 0.1, cruise: 0 },
    air: { alt: 8000, ias: 170 },
    minRunway: 600,
    restHeight: CGY,
    pilotEye: B(-0.272, 1.79, 3.05),
    frame: { cgs: CGS, cgy: CGY },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.26, 3.96], side: 0, area: 2.93, chord: 0.84, AR: 4.5, cl0: 0, cm0: 0, cd0: 0.0085, stall: 17, incidence: -0.6, sweep: 10, elevator: 0.95, downwash: 0.75, propwash: 0.5 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.78, 4.5], side: 0, vertical: true, area: 1.75, chord: 1.1, AR: 1.9, cl0: 0, cm0: 0, cd0: 0.0085, stall: 21, incidence: 0, sweep: 30, rudder: 0.75, propwash: 0.6 },
    ],
    fuselageCdA: [1.7, 1.9, 0.178], fuselagePos: [0, 0.05, 0.1],
    gear: [
      { name: 'nose', pos: [0, -CGY - 0.06, 1.475 - CGS], k: 30000, c: 3000, steer: true, radius: 0.178, wheelI: 0.1,
        oleo: { tireK: 1.6e5, preload: 1150, stroke: 0.18, gamma: 1.3, cc: [900, 1700], cr: [2700, 1700], kBottom: 8e5 }, limit: [22000, 32000], rise: 0.1, fStatic: 2700, stub: B(0, 0.7, 1.42) },
      { name: 'left', pos: [-1.086, -CGY - 0.09, 3.233 - CGS], k: 60000, c: 5000, brake: true, radius: 0.19, wheelI: 0.32, brakeTorque: 330,
        oleo: { tireK: 2.6e5, preload: 2450, stroke: 0.2, gamma: 1.3, cc: [1300, 2500], cr: [3800, 2300], kBottom: 1.2e6 }, limit: [42000, 62000], rise: 0.12, fStatic: 5600, stub: B(-1.07, 0.75, 3.06) },
      { name: 'right', pos: [1.086, -CGY - 0.09, 3.233 - CGS], k: 60000, c: 5000, brake: true, radius: 0.19, wheelI: 0.32, brakeTorque: 330,
        oleo: { tireK: 2.6e5, preload: 2450, stroke: 0.2, gamma: 1.3, cc: [1300, 2500], cr: [3800, 2300], kBottom: 1.2e6 }, limit: [42000, 62000], rise: 0.12, fStatic: 5600, stub: B(1.07, 0.75, 3.06) },
    ],
    tireFnMax: 1.6e5,
    fuselageCap: [2.6e5, 1.3e7], fireImpact: 2.6e5,
    wingLoad: [7.0, -5.0, 9.4, -6.6], // +6 / -4 g limit, x1.5 ultimate
    parts: {
      leftWingInner: { mass: 80, pivot: B(-0.6, 0.8, 3.0), centroid: B(-1.7, 0.83, 3.05), bounds: [B(-2.75, 0.68, 2.3), B(-0.6, 1.0, 4.25)], cap: 16000, fcap: 2.6e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 50, pivot: B(-2.75, 0.88, 3.0), centroid: B(-3.9, 0.95, 3.0), bounds: [B(-5.15, 0.85, 2.5), B(-2.75, 1.33, 3.8)], cap: 8000, fcap: 1.3e5 },
      rightWingInner: { mass: 80, pivot: B(0.6, 0.8, 3.0), centroid: B(1.7, 0.83, 3.05), bounds: [B(0.6, 0.68, 2.3), B(2.75, 1.0, 4.25)], cap: 16000, fcap: 2.6e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 50, pivot: B(2.75, 0.88, 3.0), centroid: B(3.9, 0.95, 3.0), bounds: [B(2.75, 0.85, 2.5), B(5.15, 1.33, 3.8)], cap: 8000, fcap: 1.3e5 },
      hstab: { mass: 16, pivot: B(0, 1.35, 6.9), centroid: B(0, 1.35, 7.0), bounds: [B(-1.82, 1.25, 6.5), B(1.82, 1.45, 7.55)], cap: 4000, fcap: 7e4 },
      vstab: { mass: 18, pivot: B(0, 1.4, 7.4), centroid: B(0, 1.95, 7.7), bounds: [B(-0.1, 1.0, 6.6), B(0.1, 2.64, 8.42)], cap: 5000, fcap: 8e4 },
    },
    hull: [
      ['noseTip', ...B(0, 1.3, 0.02), 'fuselage', 0.5], ['noseChin', ...B(0, 0.93, 0.75), 'fuselage', 0.6], ['bellyF', ...B(0, 0.72, 2.2), 'fuselage', 0.15],
      ['bellyM', ...B(0, 0.665, 3.4), 'fuselage', 0.1], ['bellyA', ...B(0, 0.75, 4.7), 'fuselage', 0.1], ['tailSkid', ...B(0, 0.647, 6.55), 'fuselage', 0.2], ['tailEnd', ...B(0, 0.98, 8.05), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 2.0, 2.8), 'fuselage', 0.3], ['roofA', ...B(0, 1.98, 3.7), 'fuselage', 0.3], ['finTop', ...B(0, 2.62, 8.0), 'vstab', 0.5], ['noseStub', ...B(0, 0.75, 1.42), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.61, 1.2, 2.8), 'fuselage', 0.2], ['sideAL', ...B(-0.35, 1.25, 5.2), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.9, 0.72, 2.5), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-2.7, 0.86, 2.6), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-2.7, 0.88, 3.7), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-4.7, 0.95, 2.72), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-5.1, 1.28, 3.3), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.8, 1.35, 7.1), 'hstab', 0.3], ['leftStub', ...B(-1.07, 0.7, 3.1), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, 1.2, 1.1), 0.6, 0.3, 0.6, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, 1.2, 2.4), 1.5, 0.5, 1.3, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, 1.2, 3.7), 1.4, 0.5, 1.3, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, 1.25, 5.3), 0.5, 0.3, 0.8, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, 1.2, 7.0), 0.15, 0.2, 0.4, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 1.35, 7.0), 0.08, 0.05, 1.8, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-1.7, 0.83, 3.0), 0.5, 0.1, 3.0, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-3.9, 0.95, 3.0), 0.2, 0.07, 2.2, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
