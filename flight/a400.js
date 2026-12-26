// Airbus A400M Atlas flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.A400. Flown through the FLCS in sim/f22/fcs.js (the real aircraft is fly-by-wire too) with transport
// limits; the four TP400-D6 turboprops are run by sim/f22/engine.js as thrust sources (no afterburner) whose thrust
// falls off with airspeed like a propeller's (ramDry table vs Mach).
//
// Real aircraft: span 42.4 m, length 45.1 m, height 14.7 m, wing 221.5 m^2 (AR 8.1), empty ~78 600 kg, internal
// fuel 50 500 kg, payload 37 000 kg, MTOW 141 000 kg. TP400: 8 200 kW each, 5.3 m eight-blade propellers.
// Cruise M0.68-0.72, Vmo 300 KCAS, ceiling 40 000 ft. High wing, T-tail, rear cargo ramp, 2 x 3 twin-wheel
// main gear rows in the side sponsons (retract straight up), twin nose wheels.
//
// Geometry from the visual model (Sketchfab "Airbus A400M Atlas - ZM403" by mgg8, CC0): metres, nose +Z, left +X,
// up +Y, tires on y = 0; CG at model (z 5.4 = 25 % MAC, y 3.6):
//   body = (-mx, my - 3.6, 5.4 - mz)
// Gear: nose tires (0, 0, 17.27), main rows at z 2.19 / 3.99 / 5.79, x +-2.74 / +-3.56 -> 10.6 % on the nose.
// The flight-model tire points sit one static stroke below the modelled tires (rest = model on the ground).
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.A400 = {
    name: 'A400M Atlas',
    jet: true,
    transport: true,
    // reference mass: empty 78 600 + crew 300 + 6 cargo pallets 12 000 + fuel 25 000 kg
    mass: 115900,
    emptyMass: 78600, mtow: 141000, maxFuel: 50500, fuelRef: 25000,
    inertia: [4.6e6, 8.6e6, 4.4e6], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'eng1', pos: [-12.74, 0.8, -3.8], maxThrust: 112000 },
      { name: 'eng2', pos: [-6.83, 1.12, -5.5], maxThrust: 112000 },
      { name: 'eng3', pos: [6.83, 1.12, -5.5], maxThrust: 112000 },
      { name: 'eng4', pos: [12.74, 0.8, -3.8], maxThrust: 112000 },
    ],
    engineData: {
      count: 4, idle: 4000, mil: 112000, max: 112000, ab: false, sfc: 1.2e-5,
      // propeller thrust ~ power / airspeed: strong static pull, falling with speed (the 8.2 MW turboshaft is
      // flat-rated, so the density lapse is mild)
      ramDry: [[0, 1], [0.1, 0.86], [0.2, 0.7], [0.3, 0.57], [0.4, 0.46], [0.5, 0.37], [0.6, 0.36], [0.7, 0.33], [0.8, 0.2]],
      lapse: 0.42, // density exponent (turbofans 0.75)
      ramAB: [[0, 1], [1, 1]],
      t2Limit: 340,
    },
    fcs: { alphaMax: 14, gMax: 2.5, gMin: -1.0, pMax: 30, lift: 5.0, onSpeed: 8, gainPitch: 2.2, gainRoll: 1.6, noLaunch: true },
    maxRPM: 860,
    // Fowler flaps (with the gear handle / slow flight, FCS)
    flapNotches: [0, 1], flapMaxDeg: 30, flapTime: 6,
    flapEffect: { cl: 1.0, stall: 0, cm: 0, cd: 0.045 },
    // wing spoilers as speedbrakes: drag + lift dump on the wing panels
    speedbrake: { cd: 0.06, liftDump: 0.25, cm: 0, time: 1.5 },
    gearTransit: 8, gearRetractRise: 1.0,
    gearCdA: 4.0, doorCdA: 1.5, gearDragPos: [0, -3.0, 1.4],
    stabTrim: 0,
    mach: { mcr: 0.72, tuck: 0, stall: 3, wave: { mdd: 0.76, mPeak: 0.95, peak: 0.04, sup: 0.7 } },
    downwashAR: 8.1,
    munk: [80, 40],
    ref: { area: 221.5, chord: 5.4, span: 42.4 },
    rateDamp: [-3, -0.3, -0.15],
    groundEffect: { h: 4.5, span: 38 },
    steer: { deg: 55, v0: 4, v1: 30 },
    vSpeeds: { vs: 95, vref: 125, vr: 110, vlo: 200, vle: 200, vmo: 300, mmo: 0.72 },
    restHeight: 3.6,
    pilotEye: [-0.62, 1.22, -14.1], // left seat
    surfaces: [
      // [0] and [2] = inner wing (fm.alpha): Fowler flaps. Outer: ailerons (+ the outboard flap segment)
      { name: 'wingLI', part: 'leftWingInner', pos: [-7.4, 2.6, -0.5], side: -1, area: 76, chord: 6.4, AR: 8.1, cl0: 0.3, cm0: -0.05, cd0: 0.0065, stall: 15, incidence: 2, dihedral: 0, sweep: 15, flap: true, spoiler: true, aileron: 0.25 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-16.5, 1.9, 1.9], side: -1, area: 35, chord: 3.8, AR: 8.1, cl0: 0.3, cm0: -0.05, cd0: 0.0065, stall: 16, incidence: 1, dihedral: -2, sweep: 15, aileron: 1.6 },
      { name: 'wingRI', part: 'rightWingInner', pos: [7.4, 2.6, -0.5], side: 1, area: 76, chord: 6.4, AR: 8.1, cl0: 0.3, cm0: -0.05, cd0: 0.0065, stall: 15, incidence: 2, dihedral: 0, sweep: 15, flap: true, spoiler: true, aileron: -0.25 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [16.5, 1.9, 1.9], side: 1, area: 35, chord: 3.8, AR: 8.1, cl0: 0.3, cm0: -0.05, cd0: 0.0065, stall: 16, incidence: 1, dihedral: -2, sweep: 15, aileron: -1.6 },
      { name: 'hstabL', part: 'hstab', pos: [-4.5, 10.0, 22.9], side: 0, area: 31, chord: 3.4, AR: 5.2, cl0: 0, cm0: 0, cd0: 0.006, stall: 20, incidence: -1.5, sweep: 30, elevator: 1.0, downwash: 0.4 },
      { name: 'hstabR', part: 'hstab', pos: [4.5, 10.0, 22.9], side: 0, area: 31, chord: 3.4, AR: 5.2, cl0: 0, cm0: 0, cd0: 0.006, stall: 20, incidence: -1.5, sweep: 30, elevator: 1.0, downwash: 0.4 },
      { name: 'vstab', part: 'vstab', pos: [0, 6.4, 18.9], side: 0, vertical: true, area: 48, chord: 6.6, AR: 1.6, cl0: 0, cm0: 0, cd0: 0.006, stall: 24, incidence: 0, sweep: 32, rudder: 0.9 },
    ],
    fuselageCdA: [60, 120, 6.0], // side, vertical, frontal (frontal includes nacelles, sponsons, props)
    fuselagePos: [0, 0, 0],
    gear: [
      { name: 'nose', pos: [0, -3.74, -11.87], k: 600000, c: 60000, steer: true, radius: 0.48, wheelI: 4,
        oleo: { tireK: 6e6, preload: 70000, stroke: 0.4, gamma: 1.3, cc: [45000, 60000], cr: [100000, 50000], kBottom: 2e7 },
        limit: [1.3e6, 1.9e6], rise: 0.2, fStatic: 120000, stub: [0, -2.0, -11.87] },
      { name: 'left', pos: [-3.15, -3.74, 1.41], k: 4e6, c: 3e5, brake: true, radius: 0.55, wheelI: 40, brakeTorque: 130000,
        oleo: { tireK: 2e7, preload: 320000, stroke: 0.45, gamma: 1.3, cc: [180000, 250000], cr: [400000, 200000], kBottom: 8e7 },
        limit: [3.4e6, 5.0e6], rise: 0.25, fStatic: 505000, stub: [-3.15, -2.5, 1.41] },
      { name: 'right', pos: [3.15, -3.74, 1.41], k: 4e6, c: 3e5, brake: true, radius: 0.55, wheelI: 40, brakeTorque: 130000,
        oleo: { tireK: 2e7, preload: 320000, stroke: 0.45, gamma: 1.3, cc: [180000, 250000], cr: [400000, 200000], kBottom: 8e7 },
        limit: [3.4e6, 5.0e6], rise: 0.25, fStatic: 505000, stub: [3.15, -2.5, 1.41] },
    ],
    tireFnMax: 8e6,
    fuselageCap: [2.5e7, 1.2e9],
    fireImpact: 1.5e7,
    wingLoad: [3.0, -1.4, 4.2, -2.0], // half-wing lift / half weight: +2.5 / -1 g design, 150 % ultimate
    parts: {
      leftWingInner: { mass: 6000, pivot: [-2.8, 2.6, 0], centroid: [-7.4, 2.6, -0.5], bounds: [[-12, 1.8, -4.2], [-2.8, 3.4, 4.4]], cap: 2.2e6, fcap: 4e7, child: 'leftWingOuter' },
      leftWingOuter: { mass: 2500, pivot: [-12, 2.0, 1], centroid: [-16.5, 1.9, 1.9], bounds: [[-21.3, 1.2, -0.6], [-12, 2.6, 5.2]], cap: 1e6, fcap: 2e7 },
      rightWingInner: { mass: 6000, pivot: [2.8, 2.6, 0], centroid: [7.4, 2.6, -0.5], bounds: [[2.8, 1.8, -4.2], [12, 3.4, 4.4]], cap: 2.2e6, fcap: 4e7, child: 'rightWingOuter' },
      rightWingOuter: { mass: 2500, pivot: [12, 2.0, 1], centroid: [16.5, 1.9, 1.9], bounds: [[12, 1.2, -0.6], [21.3, 2.6, 5.2]], cap: 1e6, fcap: 2e7 },
      hstab: { mass: 1200, pivot: [0, 9.9, 20], centroid: [0, 10, 23], bounds: [[-9.5, 9.6, 19.5], [9.5, 10.4, 28.2]], cap: 4e5, fcap: 6e6 },
      vstab: { mass: 1500, pivot: [0, 3, 15], centroid: [0, 6.4, 19], bounds: [[-0.5, 2.8, 12.5], [0.5, 11, 26.6]], cap: 5e5, fcap: 8e6 },
    },
    hull: [
      ['noseTip', 0, -0.35, -16.97, 'fuselage', 0.6], ['noseChin', 0, -1.5, -14.5, 'fuselage', 0.6],
      ['bellyF', 0, -1.8, -9, 'fuselage', 0.15], ['bellyM', 0, -2.55, 1.4, 'fuselage', 0.1], ['bellyA', 0, -1.6, 7.4, 'fuselage', 0.1],
      ['tailStrike', 0, -0.64, 11.4, 'fuselage', 0.2], ['tailCone', 0, 2.8, 22.4, 'fuselage', 0.3],
      ['cockpit', 0, 1.6, -14.5, 'fuselage', 0.3], ['spine', 0, 2.7, -2, 'fuselage', 0.3], ['spineA', 0, 2.5, 12, 'fuselage', 0.2],
      ['finTop', 0, 11, 23, 'vstab', 0.5],
      ['noseStub', 0, -2.0, -11.87, 'noseGear', 1.0],
      ...mirror([
        ['sponsonL', -3.7, -2.5, 1.4, 'fuselage', 0.1], ['sponsonLF', -3.4, -2.2, -5, 'fuselage', 0.1],
        ['nacelleLO', -12.74, -0.1, -3.8, 'leftWingInner', 0.3], ['nacelleLI', -6.83, 0.23, -5.5, 'leftWingInner', 0.3],
        ['wingLRoot', -3, 2.4, -2.5, 'leftWingInner', 0.3], ['wingLMid', -12, 2.0, 0, 'leftWingInner', 0.3],
        ['tipL', -21.1, 1.5, 3.6, 'leftWingOuter', 0.5], ['tipLF', -20.5, 1.5, 2.2, 'leftWingOuter', 0.5],
        ['stabTipL', -9.4, 10.0, 27, 'hstab', 0.5],
        ['leftStub', -3.15, -2.5, 1.41, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.5, -12, 14, 0.8, 30, 0.5, 0.02, 'fuselage'],
      ['body', 0, -0.5, -3, 130, 1.4, 130, 0.6, 0.008, 'fuselage'],
      ['bodyA', 0, -0.2, 7, 70, 1.0, 70, 0.3, 0.008, 'fuselage'],
      ...mirror([
        ['wingLI', -7.4, 2.4, -0.5, 20, 0.4, 70, 0.2, 0.004, 'leftWingInner'],
        ['wingLO', -16.5, 1.8, 1.9, 8, 0.3, 40, 0.15, 0.004, 'leftWingOuter'],
      ]),
    ],
    // no tail hook / launch bar: land-based only
  };
})();
