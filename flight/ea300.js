// Extra 300L (EA-300/L) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.EA300.
//
// Pilot's Operating Handbook figures: Textron Lycoming AEIO-540-L1B5 300 hp / 2700 rpm, MT MTV-9-B-C/C200-15 three-blade
// constant-speed propeller 2.00 m, span 8.00 m, length 6.96 m, height 2.62 m, empty about 671 kg, MTOW 950 kg normal (+6 / -3 g),
// 870 kg two-seat aerobatic (+/-8 g), 820 kg solo aerobatic (+/-10 g). Fuel 171 L: wings 120 L (empty for aerobatics), acro +
// centre 51 L (45.5 usable). At 820 kg: stall 55 KIAS, rotate 60, Vx 87, Vy 96, approach 80, final 72; Va 158, Vne 220, level
// 185 KIAS; 75 % 167.6 KTAS at 2000 ft; climb 2320 ft/min at 2000 ft (850 kg); take-off run 79 m, landing roll 156 m (SL, ISA);
// glide 1 : 6.2 at 80 kt; ailerons 30 deg. Roll rate 360-400 deg/s (press figures: AOPA 2021).
// Wing 10.7 m^2, symmetrical section; six turns of spin with recovery lose 2000 ft. Estimated here: inertias, CG height, control
// powers, gear spring rates.
//
// Taildragger: gear[0] is the steerable tail wheel (behind the CG, spec.steer.deg negative: it turns against the rudder), the
// main wheels stand ahead of the CG; on the ground the aircraft rests at restPitch.
// Geometry = assets/models/ea300.glb in the FlightGear frame (x aft, y right, z up): body = (y, z - CGZ, x - CGX).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = 0.09, CGZ = -0.1; // 76 cm behind the firewall (handbook range 67.1 - 84.1)
  const B = (y, z, x) => [y, z - CGZ, x - CGX];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 0.62, -0.08, -0.1] : [side * 2.3, -0.08, -0.05], area: inner ? 1.75 : 3.6, chord: inner ? 1.7 : 1.25, AR: 5.98,
    cl0: 0, cm0: 0, cd0: 0.0082, stall: inner ? 15.5 : 16.6, incidence: 0, dihedral: 0, sweep: 0,
    ...(inner ? {} : { aileron: -side * 2.1 }),
  });
  const main = (name, s) => ({ name, pos: [s * 0.889, -1.413 - 0.047 - CGZ, -0.34 - CGX], k: 76000, c: 2600, brake: true, radius: 0.156, wheelI: 0.09, brakeTorque: 330,
    spring: { k: 62000, k3: 6e6, c: 3400, hyst: 0.2 }, limit: [32000, 46000], rise: 0.12, fStatic: 3560, stub: B(s * 0.38, -0.62, -0.25) });

  FS.EA300 = {
    name: 'Extra 300L', jet: true, turboprop: { torque: 0.16, pFactor: 0.05, inertia: 1.25 }, propDiameter: 2.0, propHub: B(0, 0, -1.92),
    mass: 820, emptyMass: 671, mtow: 950, mlw: 950, maxFuel: 123, fuelRef: 36.7, // reference load: acro + centre tanks full, wings empty
    fuelTanks: { inner: 36.7, wing: 86.4 }, // kg
    inertia: [1150, 1540, 470], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: B(0, 0, -1.8), maxThrust: 6100,
      piston: { hp: 300, rpmMax: 2700, gov: [1500, 2400, 2700], idleMap: 10, ffMax: 150, phiFull: 1.4, cp0: 0.062, J0: 1.12, jExp: 2.7, eta0: 0.77, eta1: 0.87, etaV: 80, etaExp: 1.7, windCda: 0.62, oilMax: 80, crank: 120 } }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2700, volts: 14, lowFuelGal: 2.4,
    propLever: true, noAutopilot: true, mechGauges: true, noGyros: true, taildragger: true, stick: true, aerobatic: true, manualFlaps: true,
    flapNotches: [0], flapMaxDeg: 0, flapTime: 1, flapNames: ['–'], // no flaps
    approachFlaps: { loc: 0, gs: 0, final: 0 }, approachIas: { direct: 95, loc: 90, gs: 82 },
    approachTune: { flareAgl: 7, brakeBelow: 30, brake: 0.35, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 26) },
    noSpeedbrake: true, noReverse: true, fixedGear: true,
    gearCdA: 0.06, gearDragPos: [0, -0.9, -0.4],
    stabTrim: 4,
    mach: { mcr: 0.62, tuck: 0, stall: 2 },
    downwashAR: 5.98, munk: [1.6, 0.9],
    ref: { area: 10.7, chord: 1.404, span: 8.0 }, cd0Est: 0.032,
    rateDamp: [-5, -0.06, 0],
    groundEffect: { h: 1.05, span: 7.2, tail: 0.35 },
    steer: { deg: -30, v0: 3, v1: 28 },
    stallWarnMargin: 1.6,
    spin: { rate: 3.7, alpha: 42, ias: 36, snap: 8.8 }, // rad/s about the flight path, deg, m/s; snap roll rad/s
    pull: { ias: 160, exp: 1.5, alpha: 14 }, // kt: above this the pilot's arm no longer gets full elevator (about 11 g at 200 kt); deg: a held key stops here in loops and turns
    vSpeeds: { vs0: 55, vs: 55, vref: 74, vapp: 80, v1: 55, vr: 60, v2: 78, vy: 96, vx: 87, vmo: 220, vno: 158, mmo: 0.42, vle: 220, vlo: 220, vfe: [220], vg: 80, va: 158 },
    startTrim: { takeoff: 0, approach: 0.1, cruise: 0 },
    air: { alt: 5000, ias: 160 },
    minRunway: 400,
    restHeight: 1.227, restPitch: 9.2,
    pilotEye: B(0, 0.55, 1.72), // rear seat
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.28, 3.95], side: 0, area: 2.56, chord: 0.8, AR: 4.0, cl0: 0, cm0: 0, cd0: 0.0088, stall: 19, incidence: 0, sweep: 4, elevator: 0.92, downwash: 0.75, propwash: 0.5 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.55, 4.25], side: 0, vertical: true, area: 1.39, chord: 1.0, AR: 1.8, cl0: 0, cm0: 0, cd0: 0.0088, stall: 24, incidence: 0, sweep: 15, rudder: 0.95, propwash: 0.6 },
    ],
    fuselageCdA: [9.6, 2.2, 0.165], fuselagePos: [0, 0.03, 0.15], // deep sides carry the aircraft in knife edge
    // tyre bottoms with the legs unloaded; the static sag puts them on the model's parked pose
    gear: [
      { name: 'nose', pos: [0, -0.533 - 0.036 - CGZ, 5.091 - CGX], k: 22000, c: 700, steer: true, radius: 0.072, wheelI: 0.004,
        spring: { k: 25000, k3: 8e5, c: 620, hyst: 0.2 }, limit: [9000, 14000], rise: 0.05, fStatic: 926, stub: B(0, -0.25, 4.6) },
      main('left', -1), main('right', 1),
    ],
    tireFnMax: 9e4,
    fuselageCap: [2.4e5, 1e7], fireImpact: 2.2e5,
    wingLoad: [13, -13, 20, -20], // limit +/-10 g solo; the carbon spar is tested to twice that
    parts: {
      leftWingInner: { mass: 34, pivot: B(-0.34, -0.18, 0.05), centroid: B(-0.9, -0.18, 0.2), bounds: [B(-1.4, -0.31, -0.44), B(-0.34, -0.05, 1.32)], cap: 30000, fcap: 2.6e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 30, pivot: B(-1.4, -0.18, 0.1), centroid: B(-2.6, -0.18, 0.3), bounds: [B(-4.0, -0.27, -0.34), B(-1.4, -0.09, 1.14)], cap: 15000, fcap: 1.3e5 },
      rightWingInner: { mass: 34, pivot: B(0.34, -0.18, 0.05), centroid: B(0.9, -0.18, 0.2), bounds: [B(0.34, -0.31, -0.44), B(1.4, -0.05, 1.32)], cap: 30000, fcap: 2.6e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 30, pivot: B(1.4, -0.18, 0.1), centroid: B(2.6, -0.18, 0.3), bounds: [B(1.4, -0.27, -0.34), B(4.0, -0.09, 1.14)], cap: 15000, fcap: 1.3e5 },
      hstab: { mass: 12, pivot: B(0, 0.18, 3.75), centroid: B(0, 0.18, 4.1), bounds: [B(-1.6, 0.13, 3.64), B(1.6, 0.24, 4.63)], cap: 9000, fcap: 7e4 },
      vstab: { mass: 10, pivot: B(0, 0.2, 4.0), centroid: B(0, 0.6, 4.45), bounds: [B(-0.05, 0.0, 3.83), B(0.05, 1.27, 5.15)], cap: 9000, fcap: 7e4 },
    },
    hull: [
      ['noseTip', ...B(0, 0, -2.31), 'fuselage', 0.5], ['noseChin', ...B(0, -0.5, -1.4), 'fuselage', 0.6], ['bellyF', ...B(0, -0.66, -0.4), 'fuselage', 0.15],
      ['bellyM', ...B(0, -0.62, 0.9), 'fuselage', 0.1], ['bellyA', ...B(0, -0.45, 2.4), 'fuselage', 0.1], ['tailEnd', ...B(0, -0.18, 4.7), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 0.72, 1.2), 'fuselage', 0.3], ['roofA', ...B(0, 0.58, 2.3), 'fuselage', 0.3], ['finTop', ...B(0, 1.26, 4.6), 'vstab', 0.5], ['noseStub', ...B(0, -0.3, 4.8), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.46, 0, -0.6), 'fuselage', 0.2], ['sideAL', ...B(-0.4, 0.05, 1.9), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.5, -0.18, -0.42), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-1.4, -0.18, -0.35), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-1.4, -0.18, 1.12), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-3.98, -0.18, -0.16), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-3.98, -0.18, 0.62), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.58, 0.18, 4.2), 'hstab', 0.3], ['leftStub', ...B(-0.45, -0.66, -0.2), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -0.05, -1.2), 0.5, 0.35, 0.7, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, -0.15, 0.2), 1.0, 0.5, 1.2, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, -0.1, 1.4), 1.0, 0.5, 1.4, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, 0, 2.8), 0.4, 0.3, 1.0, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, 0, 4.1), 0.08, 0.16, 0.5, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 0.18, 4.1), 0.06, 0.05, 1.6, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-0.9, -0.18, 0.3), 0.3, 0.12, 1.1, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-2.6, -0.18, 0.35), 0.4, 0.08, 2.5, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
