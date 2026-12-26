// Cirrus Vision SF50 G2 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.SF50.
//
// Real aircraft: 1x Williams FJ33-5A (1846 lbf / 8.21 kN) in a dorsal nacelle, MTOW 2722 kg, empty ~1620 kg, fuel 907 kg,
// span 11.79 m, length 9.42 m, height 3.32 m, wing ~18.2 m^2, V-tail with ruddervators + two ventral fins, flaps 0 / 50 / 100 %,
// Vmo 250 KIAS / Mmo 0.53, ceiling FL310. Published: stall 67 kt (flaps), max cruise ~304-311 KTAS, take-off roll 621 m,
// landing roll 496 m, fuel ~462 lb/h at max cruise.
//
// Geometry = assets/models/sf50.glb (tools/gltf/make_sf50.mjs): station frame x right, Y up from the parked ground line,
// s aft from the nose; body = (x, Y - CGY, s - CGS).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGS = 4.02, CGY = 1.15;
  const B = (x, Y, s) => [x, Y - CGY, s - CGS];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.6, -0.27, -0.08] : [side * 4.3, -0.08, -0.07], area: inner ? 5.35 : 3.75, chord: inner ? 1.74 : 1.33, AR: 7.6,
    cl0: 0.24, cm0: -0.03, cd0: 0.0062, stall: inner ? 14.2 : 15.4, incidence: inner ? 1.4 : -0.1, dihedral: 4, sweep: 1,
    ...(inner ? { flap: true } : { aileron: -side * 0.55 }),
  });

  FS.SF50 = {
    name: 'Cirrus Vision SF50', jet: true,
    mass: 2480, emptyMass: 1640, mtow: 2722, mlw: 2585, maxFuel: 907, fuelRef: 640,
    inertia: [6200, 8600, 3900], // pitch, yaw, roll (kg m^2)
    // the nacelle sits ~1 m above the CG; the nozzle turns the jet up a little, so the effective thrust line is lower.
    // Power up = nose down.
    engines: [{ name: 'engine', pos: [0, 0.5, 2.0], maxThrust: 8210, ffScale: 0.68 }],
    // FJ33 (bypass 2.9) installed lapse (12 % intake / nozzle / bleed loss): ~2.5 kN at FL310 / M 0.52
    thrustLapse: (rho, M) => 0.875 * Math.pow(rho / 1.225, 0.8) * Math.max(0.4, 1 - M + 1.2 * M * M),
    maxRPM: 2700,
    flapNotches: [0, 0.5, 1], flapMaxDeg: 38, flapTime: 8,
    flapEffect: { cl: 0.92, stall: 2.0, cm: 0.05, cd: 0.062, curve: true },
    speedbrake: { cd: 0, liftDump: 0, cm: 0, time: 1 }, // none on the SF50
    noSpeedbrake: true, noReverse: true,
    gearTransit: 6, gearRetractRise: 0.5, gearCdA: 0.22, doorCdA: 0.08, gearDragPos: [0, -0.7, 0.1],
    stabTrim: 6, // equivalent stabilizer degrees per unit pitch trim
    mach: { mcr: 0.6, tuck: 0.02, stall: 4 },
    downwashAR: 7.6, munk: [4.2, 4.0],
    ref: { area: 18.2, chord: 1.58, span: 11.79 },
    rateDamp: [-4, -0.04, 0],
    groundEffect: { h: 1.15, span: 9, tail: 0.35 },
    steer: { deg: 28, v0: 3, v1: 32 },
    vSpeeds: { vs0: 67, vs: 82, vref: 87, vapp: 90, v1: 88, vr: 90, v2: 95, vy: 160, vmo: 250, mmo: 0.53, vle: 210, vlo: 210, vfe: [190, 190, 150], vg: 122 },
    approachTune: { flareAgl: 8, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(40 + h * 38) }, // assistant's flare (sim/ui/autopilot.js)
    startTrim: { takeoff: 0.4, approach: 0.1, cruise: 0 },
    air: { alt: 31000, ias: 185 },
    minRunway: 1000,
    restHeight: CGY,
    pilotEye: B(-0.385, 1.895, 2.66),
    frame: { cgs: CGS, cgy: CGY },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      // V-tail (42.5 deg, 2 x 2.45 m^2) + ventral fins as the equivalent horizontal and vertical surfaces
      // (area x cos^2 / sin^2 of the dihedral); the ruddervator mix is in SF50Aircraft
      { name: 'hstab', part: 'hstab', pos: [0, 1.05, 4.55], side: 0, area: 3.2, chord: 0.98, AR: 4.2, cl0: 0, cm0: 0, cd0: 0.0075, stall: 17, incidence: 1.5, sweep: 20, elevator: 0.85, downwash: 0.55 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.95, 4.5], side: 0, vertical: true, area: 2.55, chord: 1.05, AR: 1.9, cl0: 0, cm0: 0, cd0: 0.0075, stall: 22, incidence: 0, sweep: 20, rudder: 0.5 },
    ],
    fuselageCdA: [2.2, 2.6, 0.240], fuselagePos: [0, 0.1, 0.1],
    // tyre bottoms with the oleos fully extended; static sag puts them on Y = 0 at the reference mass
    gear: [
      { name: 'nose', pos: [0, -CGY - 0.06, 1.336 - CGS], k: 40000, c: 4000, steer: true, radius: 0.178, wheelI: 0.12,
        oleo: { tireK: 2e5, preload: 1500, stroke: 0.2, gamma: 1.3, cc: [1200, 2200], cr: [3600, 2200], kBottom: 1e6 }, limit: [32000, 46000], rise: 0.1, fStatic: 3420, stub: B(0, 0.7, 1.4) },
      { name: 'left', pos: [-1.235, -CGY - 0.09, 4.47 - CGS], k: 100000, c: 8000, brake: true, radius: 0.215, wheelI: 0.45, brakeTorque: 480,
        oleo: { tireK: 4.5e5, preload: 4600, stroke: 0.22, gamma: 1.3, cc: [2200, 4200], cr: [6500, 3800], kBottom: 2e6 }, limit: [70000, 105000], rise: 0.12, fStatic: 10450, stub: B(-1.2, 0.6, 4.4) },
      { name: 'right', pos: [1.235, -CGY - 0.09, 4.47 - CGS], k: 100000, c: 8000, brake: true, radius: 0.215, wheelI: 0.45, brakeTorque: 480,
        oleo: { tireK: 4.5e5, preload: 4600, stroke: 0.22, gamma: 1.3, cc: [2200, 4200], cr: [6500, 3800], kBottom: 2e6 }, limit: [70000, 105000], rise: 0.12, fStatic: 10450, stub: B(1.2, 0.6, 4.4) },
    ],
    tireFnMax: 2.5e5,
    fuselageCap: [4.5e5, 2.4e7], fireImpact: 3.5e5,
    wingLoad: [4.2, -1.9, 6.0, -2.7],
    parts: {
      leftWingInner: { mass: 130, pivot: B(-0.8, 0.8, 4.2), centroid: B(-1.9, 0.9, 4.2), bounds: [B(-3.1, 0.68, 3.3), B(-0.8, 1.1, 5.5)], cap: 20000, fcap: 3.6e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 85, pivot: B(-3.1, 0.98, 4.2), centroid: B(-4.4, 1.07, 4.1), bounds: [B(-5.9, 0.9, 3.5), B(-3.1, 1.3, 5.1)], cap: 10000, fcap: 1.8e5 },
      rightWingInner: { mass: 130, pivot: B(0.8, 0.8, 4.2), centroid: B(1.9, 0.9, 4.2), bounds: [B(0.8, 0.68, 3.3), B(3.1, 1.1, 5.5)], cap: 20000, fcap: 3.6e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 85, pivot: B(3.1, 0.98, 4.2), centroid: B(4.4, 1.07, 4.1), bounds: [B(3.1, 0.9, 3.5), B(5.9, 1.3, 5.1)], cap: 10000, fcap: 1.8e5 },
      hstab: { mass: 30, pivot: B(0, 1.6, 8.3), centroid: B(0, 2.4, 8.7), bounds: [B(-1.97, 1.6, 7.8), B(1.97, 3.3, 9.42)], cap: 6000, fcap: 9e4 },
      vstab: { mass: 30, pivot: B(0, 1.5, 8.3), centroid: B(0, 2.0, 8.7), bounds: [B(-0.6, 1.0, 7.8), B(0.6, 2.0, 9.3)], cap: 7000, fcap: 1e5, child: 'hstab' },
    },
    hull: [
      ['noseTip', ...B(0, 1.14, 0.02), 'fuselage', 0.6], ['noseChin', ...B(0, 0.83, 0.5), 'fuselage', 0.6], ['bellyF', ...B(0, 0.66, 1.9), 'fuselage', 0.15],
      ['bellyM', ...B(0, 0.587, 3.7), 'fuselage', 0.1], ['bellyA', ...B(0, 0.62, 5.0), 'fuselage', 0.1], ['tailcone1', ...B(0, 0.9, 6.7), 'fuselage', 0.15],
      ['tailSkid', ...B(0, 1.13, 7.85), 'fuselage', 0.2], ['tailEnd', ...B(0, 1.42, 9.3), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 2.3, 2.7), 'fuselage', 0.3], ['roofA', ...B(0, 2.3, 4.2), 'fuselage', 0.3], ['nacelleTop', ...B(0, 2.57, 5.3), 'fuselage', 0.3],
      ['noseStub', ...B(0, 0.7, 1.4), 'noseGear', 1.0],
      ...mirror([
        ['bellyFL', ...B(-0.5, 0.7, 2.6), 'fuselage', 0.15], ['sideFL', ...B(-0.86, 1.35, 3.2), 'fuselage', 0.2], ['sideAL', ...B(-0.68, 1.35, 5.4), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-1.0, 0.66, 3.4), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-3.0, 0.95, 3.6), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-3.0, 0.95, 5.0), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-5.7, 1.16, 3.75), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-5.7, 1.2, 4.75), 'leftWingOuter', 0.3],
        ['ventralL', ...B(-0.6, 1.02, 8.9), 'fuselage', 0.3], ['hstabL', ...B(-1.95, 3.27, 9.0), 'hstab', 0.3], ['leftStub', ...B(-1.2, 0.62, 4.3), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, 1.1, 0.9), 0.6, 0.35, 0.8, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, 1.35, 2.5), 3.2, 0.7, 2.4, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, 1.35, 4.2), 3.4, 0.75, 2.6, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, 1.35, 6.0), 1.2, 0.45, 1.5, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, 1.42, 7.8), 0.35, 0.25, 0.6, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 2.3, 8.7), 0.12, 0.06, 2.6, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-1.9, 0.9, 4.25), 0.75, 0.12, 4.6, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-4.4, 1.07, 4.1), 0.3, 0.08, 3.4, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
