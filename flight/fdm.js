// Flight dynamics, X-Plane style: instead of lookup-table stability derivatives, every lifting surface
// (wing panels, stabilizer, fin) computes its own local airflow, angle of attack, lift, drag and pitching
// moment each step, and the forces are summed into a 6-DOF rigid body. Stability, damping, stalls and
// spins all fall out of the geometry.
//
// Ground / crash physics (see sim/CONTRACT.md "Damage & crash physics"):
//  - tires: penalty normal force from a per-gear strut model (C172 spring-steel mains, oleo nose strut),
//    slip-based tire friction (longitudinal slip from a spinning wheel, lateral slip angle, combined
//    friction curve per surface), wheel spin-up at touchdown, brakes as wheel torque, shimmy-damped steering.
//  - airframe: ~35 metal contact points (cowling, belly, roof, wing tips/roots, tail, fin, stab tips),
//    solved as velocity-level impulses with Coulomb friction (+ ploughing on soft ground), so a wreck
//    slides, digs in, noses over or cartwheels and comes to rest by itself.
//  - damage: gear strut overload -> bent / collapsed, prop strike, part damage from impact + scrape
//    energy -> detached panels (removed from the aero model, mass/CG/inertia updated), fuselage health.
//  - water: buoyant volumes with flooding + hydrodynamic drag (ditching floats, then sinks).
//
// Jets (spec.jet, e.g. FS.LJ35 in flight/lj35.js; see sim/CONTRACT.md "Learjet 35A"): per-engine thrust from
// fm.jetThrust [N, N] (or a built-in spool model from throttle) at spec.engines[i].pos, no propeller effects and no
// prop-strike hardpoint; retractable gear (fm.controls.gear -> fm.gearPos over spec.gearTransit, squat switch,
// fm.hydraulics, wheels only load when locked down, collapse when caught in transit, gear + door drag);
// speedbrakes / spoilers (fm.controls.speedbrake -> fm.speedbrakePos: drag + lift dump); trimmable stabilizer
// (spec.stabTrim); compressibility (lift slope, wave drag, high-Mach stall, Mach tuck; fm.mach); fuselage Munk
// moments; spec-driven flaps / steering / strut / damage limits. Everything is gated on spec fields, so the C172
// (classic and systems mode) is bit-identical to before.
//
// Frames: world is Y-up, north = -Z, east = +X. Body: nose = -Z, up = +Y, right wing = +X.
// Body rates: w[0] > 0 = pitch up, w[1] > 0 = yaw left, w[2] > 0 = roll left.
(function () {
  const TE = window.TE || (window.TE = {});
  const FS = window.FS || (window.FS = {});
  const { vec3, quat } = TE;
  const DEG = Math.PI / 180;
  const G = 9.81;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const approach = (x, target, rate) => x + clamp(target - x, -rate, rate);
  const FLAP_BALLOON = 0.0; // extra nose-up wing pitching moment per unit flap (systems mode); tuned below
  // Tire/surface: [peak mu, slide mu / peak mu, rolling resistance, soft (sinkage / ploughing 0..1.5)]
  const TIRE = {
    asphalt: [0.85, 0.82, 0.015, 0], concrete: [0.9, 0.82, 0.014, 0], grass: [0.52, 0.86, 0.065, 0.6],
    dirt: [0.62, 0.86, 0.04, 0.8], sand: [0.48, 0.9, 0.13, 1.3], snow: [0.3, 0.8, 0.035, 0.5],
    ice: [0.1, 0.8, 0.012, 0], rock: [0.75, 0.85, 0.025, 0], forest: [0.55, 0.86, 0.08, 1.0],
  };
  // Metal (skin / structure) on surface: [Coulomb mu, ploughing factor]
  const METAL = {
    asphalt: [0.4, 0.05], concrete: [0.42, 0.05], grass: [0.55, 0.9], dirt: [0.6, 1.0], sand: [0.6, 1.4],
    snow: [0.15, 0.5], ice: [0.08, 0], rock: [0.5, 0.2], forest: [0.6, 1.3],
  };
  const surfKey = (gr) => (TIRE[gr.surface] ? gr.surface : gr.grass ? 'grass' : 'asphalt');
  const RHO_W = 1000;
  const GEAR_KEYS = ['noseGear', 'leftGear', 'rightGear'];
  const PART_KEYS = ['leftWingOuter', 'leftWingInner', 'rightWingOuter', 'rightWingInner', 'hstab', 'vstab'];

  // ISA atmosphere: density (kg/m^3) at altitude h (m). Troposphere formula unchanged below 11 km (the C172 never
  // gets there); isothermal stratosphere above (matters for the jet at FL350-450).
  FS.airDensity = (h) => (h <= 11000 ? 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * h), 4.2559) : 0.36390865 * Math.exp(-(h - 11000) / 6341.6));
  FS.airTemp = (h) => (h <= 11000 ? 288.15 - 0.0065 * h : 216.65); // K
  FS.airPressure = (h) => (h <= 11000 ? 101325 * Math.pow(Math.max(0.1, 1 - 2.25577e-5 * h), 5.25588) : 22632.03 * Math.exp(-(h - 11000) / 6341.6)); // Pa
  FS.speedOfSound = (h) => Math.sqrt(401.874 * FS.airTemp(h)); // m/s (gamma R = 1.4 * 287.053)
  // Calibrated airspeed (m/s) from true airspeed (m/s) at altitude h (m): compressible pitot (subsonic).
  FS.casFromTas = (tas, h) => {
    const M = tas / FS.speedOfSound(h), p = FS.airPressure(h);
    const qc = p * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
    return 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 2 / 7) - 1));
  };
  // Turbofan thrust lapse (fraction of sea-level static thrust available at full throttle), density rho, Mach M.
  // TFE731-2-like: ~0.88 at SL / M0.3, ~0.28 at FL410 / M0.77 (max continuous), ~0.25 at FL450 / M0.75.
  FS.jetLapse = (rho, M) => Math.pow(rho / 1.225, 0.65) * (1 - 0.45 * M + 0.12 * M * M);

  // Lift / drag coefficients for a surface at angle of attack `a` (radians, full -180..180 range).
  // kM (optional, jet only): compressibility factor on the lift-curve slope.
  function coefficients(s, a, dCL, stallAngle, kM) {
    const slope0 = (2 * Math.PI * s.AR) / (s.AR + 2);
    const slope = kM ? slope0 * kM : slope0;
    let lin = s.cl0 + slope * a + dCL;
    // slender delta (spec surface.vortex = Kv, Polhamus): leading-edge vortex lift Kv sin^2 a cos a on top of the
    // potential lift (fades out supersonic with kM < 1: the vortex needs a subsonic leading edge... kept simple)
    if (s.vortex) { const sa = Math.sin(clamp(a, -0.7, 0.7)); lin += s.vortex * sa * Math.abs(sa) * Math.cos(a) * Math.min(1, kM || 1); }
    const plate = 1.0 * Math.sin(2 * a); // flat plate, post stall
    const over = a > 0 ? a - stallAngle : -a - (stallAngle - 1 * DEG);
    const stalled = smooth(0, 7 * DEG, over);
    const cl = lin * (1 - stalled) + plate * stalled;
    // induced drag: elliptic-ish (Oswald 0.78) or, for a sharp-edged delta without leading-edge suction
    // (surface.noSuction = fraction of the suction lost, 1 = none recovered), CDi = CL tan a
    const cdi = s.noSuction
      ? Math.abs(cl * Math.tan(clamp(a, -0.7, 0.7))) * s.noSuction + ((1 - s.noSuction) * cl * cl) / (Math.PI * 0.78 * s.AR)
      : (cl * cl) / (Math.PI * 0.78 * s.AR);
    const cd = s.cd0 + cdi + stalled * 1.25 * Math.sin(a) ** 2 + Math.abs(dCL) * 0.04;
    return { cl, cd, stalled };
  }

  // Rotate (x, y, z) by unit quaternion q into out (no allocation).
  function qrot(q, x, y, z, out) {
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    out[0] = x + qw * tx + qy * tz - qz * ty;
    out[1] = y + qw * ty + qz * tx - qx * tz;
    out[2] = z + qw * tz + qx * ty - qy * tx;
    return out;
  }

  // Cessna 172-like trainer.
  FS.C172 = {
    name: 'Cessna 172SP Skyhawk',
    mass: 1043, // kg, 2 people + 3/4 fuel
    inertia: [1825, 2667, 1285], // pitch, yaw, roll (kg m^2)
    maxPower: 134000, // W (180 hp)
    propDiameter: 1.9,
    propHub: [0, -0.07, -2.05], // body position of the prop disc centre
    maxRPM: 2700,
    // Used only when a systems module drives the engine (fm.enginePower defined): fixed-pitch prop and
    // engine rotating-mass model. Torque absorbed by the prop Q = rho D^5 cq0 (n^2 + a n V/D - b V^2/D^2)
    // (= Cq(J) n^2 with Cq(J) = cq0 (1 + aJ - bJ^2)), i.e. power ~ rpm^3, negative (windmilling) at high J.
    grossPower: 147000, // W, combustion (indicated minus pumping) power at enginePower = 1
    prop: { cq0: 0.0102, J1: 0.604, c: 5.03, inertia: 3.2, fric0: 25, fric1: 28, breakaway: 85, compression: 20, v0: 36 },
    flapNotches: [0, 10 / 30, 20 / 30, 1], // 0, 10, 20, 30 degrees
    vSpeeds: { vs0: 40, vs: 48, vfe: 85, vno: 129, vne: 163, vr: 55, vy: 74 }, // knots
    surfaces: [
      // pos = aerodynamic center (body m), span axis, area m^2, chord m, AR, cl0, cm0, stall (deg), incidence (deg)
      { name: 'wingLI', part: 'leftWingInner', pos: [-1.45, 1.05, -0.12], side: -1, area: 4.3, chord: 1.5, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 15, incidence: 1.5, dihedral: 1.7, flap: true },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.25, 1.13, -0.12], side: -1, area: 4.0, chord: 1.4, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 16.5, incidence: 0.5, dihedral: 1.7, aileron: 1 },
      { name: 'wingRI', part: 'rightWingInner', pos: [1.45, 1.05, -0.12], side: 1, area: 4.3, chord: 1.5, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 15, incidence: 1.5, dihedral: 1.7, flap: true },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.25, 1.13, -0.12], side: 1, area: 4.0, chord: 1.4, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 16.5, incidence: 0.5, dihedral: 1.7, aileron: -1 },
      { name: 'hstab', part: 'hstab', pos: [0, 0.3, 4.55], side: 0, area: 3.0, chord: 1.0, AR: 3.8, cl0: 0, cm0: 0, cd0: 0.011, stall: 16, incidence: 1.2, elevator: true, downwash: true, propwash: 0.55 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.0, 4.75], side: 0, vertical: true, area: 1.6, chord: 1.1, AR: 2.2, cl0: 0, cm0: 0, cd0: 0.011, stall: 18, incidence: 0, rudder: true, propwash: 0.4 },
    ],
    fuselageCdA: [1.6, 2.4, 0.36], // side, vertical, frontal (m^2)
    // Landing gear: body position of the tire bottom when unloaded. k / c = classic (no systems) spring model.
    // Systems mode: nose = oleo-pneumatic strut (tire knee, preloaded progressive air spring, strong
    // orifice damping, rebound > compression); mains = spring-steel legs (stiff, progressive, lightly
    // damped -> they bounce if you land hard / flat). limit = [bent, collapsed] equivalent strut load (N).
    gear: [
      { name: 'nose', pos: [0, -1.32, -1.55], k: 32000, c: 3200, steer: true, radius: 0.2, wheelI: 0.12,
        oleo: { tireK: 90000, preload: 900, stroke: 0.18, gamma: 1.4, cc: [1800, 350], cr: [4000, 2500] },
        limit: [25000, 35000], rise: 0.07, fStatic: 2200, stub: [0, -0.86, -1.5] },
      { name: 'left', pos: [-1.25, -1.32, 0.42], k: 52000, c: 5200, brake: true, radius: 0.24, wheelI: 0.3, brakeTorque: 760,
        spring: { k: 46000, k3: 2e5, c: 1200, hyst: 0.22 }, limit: [23000, 33000], rise: 0.12, fStatic: 4300, stub: [-0.85, -0.82, 0.42] },
      { name: 'right', pos: [1.25, -1.32, 0.42], k: 52000, c: 5200, brake: true, radius: 0.24, wheelI: 0.3, brakeTorque: 760,
        spring: { k: 46000, k3: 2e5, c: 1200, hyst: 0.22 }, limit: [23000, 33000], rise: 0.12, fStatic: 4300, stub: [0.85, -0.82, 0.42] },
    ],
    // Structural parts that can be damaged / torn off. pivot = joint (body), centroid = mass centre (body),
    // bounds = body-frame box [min, max] of the panel. capacity = impact energy (J) / scrape energy (J) to tear off.
    parts: {
      leftWingInner: { mass: 38, pivot: [-0.56, 0.95, 0.4], centroid: [-1.75, 0.98, 0.35], bounds: [[-2.95, 0.88, -0.45], [-0.56, 1.12, 1.25]], cap: 7000, fcap: 140000, child: 'leftWingOuter' },
      leftWingOuter: { mass: 22, pivot: [-2.95, 1.01, 0.45], centroid: [-4.1, 1.05, 0.5], bounds: [[-5.5, 0.95, -0.42], [-2.95, 1.15, 1.25]], cap: 2600, fcap: 60000 },
      rightWingInner: { mass: 38, pivot: [0.56, 0.95, 0.4], centroid: [1.75, 0.98, 0.35], bounds: [[0.56, 0.88, -0.45], [2.95, 1.12, 1.25]], cap: 7000, fcap: 140000, child: 'rightWingOuter' },
      rightWingOuter: { mass: 22, pivot: [2.95, 1.01, 0.45], centroid: [4.1, 1.05, 0.5], bounds: [[2.95, 0.95, -0.42], [5.5, 1.15, 1.25]], cap: 2600, fcap: 60000 },
      hstab: { mass: 14, pivot: [0, -0.085, 4.9], centroid: [0, -0.085, 5.15], bounds: [[-1.75, -0.15, 4.56], [1.75, 0.0, 5.8]], cap: 2200, fcap: 50000 },
      vstab: { mass: 9, pivot: [0, 0.05, 4.9], centroid: [0, 0.7, 5.2], bounds: [[-0.1, 0.04, 4.24], [0.1, 1.45, 5.92]], cap: 1600, fcap: 40000 },
    },
    // Metal contact points: [name, x, y, z, part, dig (0..1: how much it ploughs into soft ground)]
    // Parts: fuselage, wing panels, hstab, vstab; gear stubs only take part once that gear collapsed.
    hull: [
      ['spinner', 0, -0.07, -2.15, 'fuselage', 0.7], ['cowlChin', 0, -0.5, -1.95, 'fuselage', 0.9],
      ['cowlBottom', 0, -0.59, -1.55, 'fuselage', 0.8], ['cowlTop', 0, 0.33, -1.75, 'fuselage', 0.3],
      ['cowlL', -0.5, -0.1, -1.65, 'fuselage', 0.4], ['cowlR', 0.5, -0.1, -1.65, 'fuselage', 0.4],
      ['firewallL', -0.45, -0.6, -1.1, 'fuselage', 0.3], ['firewallR', 0.45, -0.6, -1.1, 'fuselage', 0.3],
      ['bellyF', 0, -0.61, -0.5, 'fuselage', 0.1], ['bellyL', -0.4, -0.58, 0.4, 'fuselage', 0.1],
      ['bellyR', 0.4, -0.58, 0.4, 'fuselage', 0.1], ['bellyA', 0, -0.53, 1.2, 'fuselage', 0.1],
      ['tailcone1', 0, -0.4, 2.3, 'fuselage', 0.1], ['tailcone2', 0, -0.31, 3.5, 'fuselage', 0.15],
      ['tailSkid', 0, -0.27, 4.7, 'fuselage', 0.2], ['tailEnd', 0, -0.08, 5.62, 'fuselage', 0.2],
      ['sideFL', -0.56, 0.2, -0.4, 'fuselage', 0.2], ['sideFR', 0.56, 0.2, -0.4, 'fuselage', 0.2],
      ['sideAL', -0.5, 0.2, 0.9, 'fuselage', 0.2], ['sideAR', 0.5, 0.2, 0.9, 'fuselage', 0.2],
      ['roofL', -0.3, 1.08, -0.3, 'fuselage', 0.3], ['roofR', 0.3, 1.08, -0.3, 'fuselage', 0.3],
      ['roofA', 0, 1.0, 0.9, 'fuselage', 0.3], ['aftTop', 0, 0.55, 2.3, 'fuselage', 0.2],
      ['wingLMidLE', -2.9, 1.0, -0.42, 'leftWingInner', 0.4], ['wingLMidTE', -2.9, 1.0, 1.2, 'leftWingInner', 0.2],
      ['wingLTipLE', -5.45, 1.09, 0.1, 'leftWingOuter', 0.5], ['wingLTipTE', -5.45, 1.09, 1.15, 'leftWingOuter', 0.3],
      ['wingRMidLE', 2.9, 1.0, -0.42, 'rightWingInner', 0.4], ['wingRMidTE', 2.9, 1.0, 1.2, 'rightWingInner', 0.2],
      ['wingRTipLE', 5.45, 1.09, 0.1, 'rightWingOuter', 0.5], ['wingRTipTE', 5.45, 1.09, 1.15, 'rightWingOuter', 0.3],
      ['hstabL', -1.7, -0.085, 5.2, 'hstab', 0.3], ['hstabR', 1.7, -0.085, 5.2, 'hstab', 0.3],
      ['finTip', 0, 1.42, 5.45, 'vstab', 0.5],
      ['noseStub', 0, -0.86, -1.5, 'noseGear', 1.0], ['leftStub', -0.85, -0.82, 0.42, 'leftGear', 0.5],
      ['rightStub', 0.85, -0.82, 0.42, 'rightGear', 0.5],
    ],
    // Buoyant volumes / hydrodynamic drag elements: [name, x, y, z, volume m^3, half height m,
    //   vertical C_D*A m^2, horizontal C_D*A m^2, flooding rate 1/s (while submerged), part]
    floats: [
      ['engine', 0, -0.15, -1.6, 0.2, 0.45, 0.7, 0.35, 0.25, 'fuselage'],
      ['cabinF', 0, 0.15, -0.55, 1.05, 0.72, 1.3, 0.25, 0.022, 'fuselage'],
      ['cabinA', 0, 0.15, 0.55, 0.95, 0.68, 1.2, 0.1, 0.02, 'fuselage'],
      ['tail1', 0, 0.06, 2.0, 0.42, 0.45, 0.8, 0.06, 0.012, 'fuselage'],
      ['tail2', 0, -0.02, 3.6, 0.15, 0.28, 0.5, 0.04, 0.01, 'fuselage'],
      ['wingLI', -1.75, 0.98, 0.35, 0.3, 0.08, 4.3, 0.12, 0.006, 'leftWingInner'],
      ['wingLO', -4.1, 1.05, 0.5, 0.2, 0.07, 4.0, 0.1, 0.007, 'leftWingOuter'],
      ['wingRI', 1.75, 0.98, 0.35, 0.3, 0.08, 4.3, 0.12, 0.006, 'rightWingInner'],
      ['wingRO', 4.1, 1.05, 0.5, 0.2, 0.07, 4.0, 0.1, 0.007, 'rightWingOuter'],
      ['hstab', 0, -0.085, 5.15, 0.04, 0.05, 3.0, 0.05, 0.02, 'hstab'],
      ['noseWheel', 0, -1.12, -1.55, 0.02, 0.2, 0.08, 0.07, 1, 'noseGear'],
      ['leftWheel', -1.25, -1.08, 0.42, 0.03, 0.24, 0.1, 0.08, 1, 'leftGear'],
      ['rightWheel', 1.25, -1.08, 0.42, 0.03, 0.24, 0.1, 0.08, 1, 'rightGear'],
    ],
  };

  const newDamage = () => ({
    noseGear: 'ok', leftGear: 'ok', rightGear: 'ok', prop: 'ok', engine: 'ok',
    leftWingOuter: 'ok', leftWingInner: 'ok', rightWingOuter: 'ok', rightWingInner: 'ok',
    hstab: 'ok', vstab: 'ok', fuselage: 1.0, destroyed: false,
  });

  class FlightModel {
    constructor(spec) {
      this.spec = spec;
      this.surfaces = spec.surfaces.map((s) => {
        // Rotate the surface frame by dihedral (about the chord axis) and incidence (about the span axis).
        const inc = s.incidence * DEG;
        let normal, span, fwd;
        if (s.vertical) {
          normal = [1, 0, 0];
          span = [0, 1, 0];
          fwd = [0, 0, -1];
        } else {
          const d = (s.dihedral || 0) * DEG * -s.side;
          normal = [Math.sin(d), Math.cos(d), 0];
          span = [Math.cos(d), -Math.sin(d), 0];
          fwd = [0, 0, -1];
        }
        // incidence: tilt leading edge up (rotate fwd & normal about span)
        const q = quat.fromAxisAngle(span, inc);
        return { ...s, normal: quat.rotate(q, normal), span, fwd: quat.rotate(q, fwd), alpha: 0, cl: 0, stalled: 0, deflection: 0 };
      });
      this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, brake: 0, parkingBrake: false, trim: 0 };
      if (spec.gearTransit) this.controls.gear = 1; // retractable gear handle: 1 = DOWN, 0 = UP
      if (spec.speedbrake) this.controls.speedbrake = 0; // 0..1
      // Systems hooks (sim/systems/Systems.js). enginePower undefined = classic behaviour (power from throttle).
      this.enginePower = undefined;
      this.engineRunning = undefined;
      this.starterTorque = 0;
      this.flapMotor = true;
      this.massDelta = 0;
      // Jet hooks (sim/systems/jet/JetSystems.js): per-engine thrust in N (negative = reverse). undefined = the
      // built-in spool model drives thrust from fm.controls.throttle (tests / no systems).
      this.jetThrust = undefined;
      this.hydraulics = undefined; // false = no hydraulic pressure: gear / speedbrakes stop where they are
      this._fusPos = spec.fuselagePos || [0, 0, 0.6];
      this._spool = spec.engines ? spec.engines.map(() => 0) : null;
      // Contact geometry (static) + per-point state (reused every step).
      const parts = spec.parts || {};
      this._hull = (spec.hull || []).map(([name, x, y, z, part, dig]) => ({ name, pos: [x, y, z], part, dig, tail: /^tail/.test(name), gear: GEAR_KEYS.indexOf(part) }));
      this._floats = (spec.floats || []).map(([name, x, y, z, vol, h, av, ah, flood, part]) => ({ name, pos: [x, y, z], vol, h, av, ah, flood, part, gear: GEAR_KEYS.indexOf(part) }));
      this._partSpec = parts;
      this._cs = this._hull.map(() => ({ i: 0, rx: 0, ry: 0, rz: 0, depth: 0, mu: 0, slop: 0, kn: 0, kt1: 0, kt2: 0, bias: 0, ln: 0, l1: 0, l2: 0, vn0: 0, vt0: 0, x: 0, y: 0, z: 0, surface: '' }));
      this._cpool = [];
      this._t3 = [0, 0, 0];
      this._t3b = [0, 0, 0];
      this.reset([0, 0, 0], 0, 0);
    }

    // heading / pitch / flight path angle in degrees (heading 0 = north); speed in m/s.
    // Restores the airframe completely (damage, detached parts, events, contacts).
    reset(pos = this.pos || [0, 0, 0], heading = 0, speed = 0, onGround = false, pitch = 0, gamma = 0) {
      this.pos = [...pos];
      const yawQ = quat.fromAxisAngle([0, 1, 0], -heading * DEG);
      this.q = quat.multiply(yawQ, quat.fromAxisAngle([1, 0, 0], pitch * DEG));
      const path = quat.rotate(quat.multiply(yawQ, quat.fromAxisAngle([1, 0, 0], gamma * DEG)), [0, 0, -1]);
      this.vel = vec3.scale(path, speed);
      this.w = [0, 0, 0];
      this.flap = this.controls.flaps;
      this.surf = { elevator: 0, aileron: 0, rudder: 0 };
      this.power = this.controls.throttle;
      this.rpm = onGround ? 800 : 2300;
      this.propAngle = 0;
      this.crashed = null;
      this.onGround = onGround;
      this.gearState = this.spec.gear.map((g) => ({
        compression: 0, load: 0, contact: false, omega: onGround ? speed / g.radius : 0, spin: 0, steer: 0, slip: 0, air: onGround ? 0 : 10, loadF: 0,
      }));
      this._gearPos = this.spec.gear.map((g) => [...g.pos]);
      this._gearToe = this.spec.gear.map(() => 0);
      this._gearDrag = this.spec.gear.map(() => 0);
      this.accelBody = [0, 0, 0];
      this.touchdown = null; // { vs (m/s), time } of the last landing
      this.time = 0;
      this.scraping = false;
      // damage & crash state
      this.damage = newDamage();
      this.events = [];
      this.contacts = [];
      this.atRest = false;
      this.tow = null; // pushback tug, see _tires
      this.sunk = false;
      for (const s of this.surfaces) { s.detached = false; s.damaged = false; }
      this._partDmg = {};
      for (const k of PART_KEYS) this._partDmg[k] = 0;
      this._fusDmg = 0;
      this._lostMass = 0;
      this._cg = [0, 0, 0];
      this._inertia = [...this.spec.inertia];
      this._hullState = this._hull.map(() => ({ contact: false, t: -10, scrapeT: -10 }));
      this._floatState = this._floats.map(() => ({ sub: 0, flood: 0, t: -10 }));
      this._steer = 0;
      this._propDead = false;
      this._propGround = 0;
      this._wingLoad = [0, 0];
      this._restT = 0;
      this._tdTime = -10;
      this._tireGround = onGround;
      this._wasOnGround = onGround;
      this._nc = 0;
      this._inWater = false;
      this._waterNear = false;
      this._maxImpact = 0;
      this._lastPos = [...this.pos];
      this._lastQ = [...this.q];
      // retractable gear / speedbrakes / jet state
      const spec = this.spec, c = this.controls;
      this.gearPos = 1; // 0 = up and locked ... 1 = down and locked (fixed gear: always 1)
      if (spec.gearTransit) {
        if (onGround) c.gear = 1;
        this.gearPos = c.gear > 0.5 ? 1 : 0;
      }
      this.speedbrakePos = spec.speedbrake ? clamp(c.speedbrake || 0, 0, 1) : 0;
      this.wow = onGround; // weight on wheels (squat switch)
      this.mach = speed / FS.speedOfSound(this.pos[1]);
      if (spec.jet) {
        this.thrust = 0;
        this.power = 0;
        // built-in spool model starts at the throttle setting (in flight) or idle (on the ground)
        const f0 = onGround ? 0.04 : 0.04 + 0.96 * clamp(c.throttle, 0, 1);
        for (let i = 0; i < this._spool.length; i++) this._spool[i] = f0;
      }
    }

    _event(type, part, x, y, z, vx, vy, vz, severity, extra) {
      const e = { type, part, pos: [x, y, z], vel: [vx, vy, vz], severity: clamp(severity, 0, 1), time: this.time };
      if (extra) Object.assign(e, extra);
      if (this.events.length > 400) this.events.splice(0, this.events.length - 300); // nobody consuming: cap
      this.events.push(e);
      return e;
    }

    _contact(kind, x, y, z, slip, load, surface, part) {
      const i = this.contacts.length;
      let c = this._cpool[i];
      if (!c) c = this._cpool[i] = { pos: [0, 0, 0], kind: '', slip: 0, load: 0, surface: '', part: '' };
      c.pos[0] = x; c.pos[1] = y; c.pos[2] = z;
      c.kind = kind; c.slip = slip; c.load = load; c.surface = surface; c.part = part;
      this.contacts.push(c);
    }

    // World position / velocity of a body point (allocates two small arrays; used only for events).
    _pointState(b) {
      const r = quat.rotate(this.q, b);
      const ww = quat.rotate(this.q, this.w);
      const v = vec3.add(this.vel, vec3.cross(ww, r));
      return { p: vec3.add(this.pos, r), v };
    }

    _setGear(i, state, sev) {
      const key = GEAR_KEYS[i], D = this.damage;
      if (D[key] === state || D[key] === 'collapsed') return;
      const g = this.spec.gear[i];
      const wasOk = D[key] === 'ok';
      D[key] = state;
      const sgn = g.pos[0] < 0 ? -1 : g.pos[0] > 0 ? 1 : 0;
      if (state === 'damaged' || (state === 'collapsed' && wasOk)) {
        // bent strut: wheel sits higher in the body (airframe lower), toe-out + scrubbing drag pulls to that side
        this._gearPos[i][1] += g.rise;
        this._gearToe[i] = sgn ? -sgn * 5 * DEG : 4 * DEG;
        this._gearDrag[i] = 0.1;
      }
      const ps = this._pointState(this._gearPos[i]);
      if (state === 'collapsed') {
        this.gearState[i].contact = false;
        this._event('gearCollapse', key, ps.p[0], ps.p[1], ps.p[2], ps.v[0], ps.v[1], ps.v[2], sev);
      } else {
        this._event('impact', key, ps.p[0], ps.p[1], ps.p[2], ps.v[0], ps.v[1], ps.v[2], sev, { damage: 'damaged' });
      }
    }

    _setPropStrike(sev, x, y, z, vx, vy, vz, hard) {
      const D = this.damage;
      if (D.prop === 'ok') {
        D.prop = 'bent';
        this._event('propStrike', 'prop', x, y, z, vx, vy, vz, sev);
      }
      if (hard && D.engine === 'ok') D.engine = 'seized';
      this._propDead = true;
    }

    // Damage a part by impact energy eImp and scrape energy eFric (J).
    _damagePart(part, eImp, eFric, x, y, z) {
      const D = this.damage;
      if (part === 'fuselage' || GEAR_KEYS.indexOf(part) >= 0) {
        const fc = this.spec.fuselageCap; // [impact J, scrape J] to destroy the fuselage
        this._fusDmg += fc ? eImp / fc[0] + eFric / fc[1] : eImp / 170000 + eFric / 4e6;
        D.fuselage = Math.max(0, 1 - this._fusDmg);
        return;
      }
      const ps = this._partSpec[part];
      if (!ps || D[part] === 'detached') return;
      this._partDmg[part] += eImp / ps.cap + eFric / ps.fcap;
      const d = this._partDmg[part];
      if (d >= 1) this._detach(part, clamp(eImp / ps.cap, 0.4, 1));
      else if (d > 0.12 && D[part] === 'ok') {
        D[part] = 'damaged';
        for (const s of this.surfaces) if (s.part === part) s.damaged = true;
        const ps2 = this._pointState(ps.centroid);
        this._event('impact', part, ps2.p[0], ps2.p[1], ps2.p[2], ps2.v[0], ps2.v[1], ps2.v[2], clamp(d, 0.1, 0.6), { damage: 'damaged' });
      }
    }

    _detach(part, sev) {
      const D = this.damage, ps = this._partSpec[part];
      if (!ps || D[part] === 'detached') return;
      if (ps.child) this._detach(ps.child, sev); // the outer panel goes with the inner one
      const st = this._pointState(ps.centroid);
      D[part] = 'detached';
      for (const s of this.surfaces) if (s.part === part) { s.detached = true; s.alpha = 0; s.cl = 0; }
      // mass / CG / inertia of what is left
      const m0 = this.spec.mass + (this.massDelta || 0) - this._lostMass;
      const c = ps.centroid, m = ps.mass, m1 = m0 - m;
      for (let k = 0; k < 3; k++) this._cg[k] = (this._cg[k] * m0 - c[k] * m) / m1;
      this._lostMass += m;
      const I = this._inertia, I0 = this.spec.inertia;
      I[0] = Math.max(0.4 * I0[0], I[0] - m * (c[1] * c[1] + c[2] * c[2]));
      I[1] = Math.max(0.4 * I0[1], I[1] - m * (c[0] * c[0] + c[2] * c[2]));
      I[2] = Math.max(0.4 * I0[2], I[2] - m * (c[0] * c[0] + c[1] * c[1]));
      const ww = quat.rotate(this.q, this.w);
      this._event('partDetached', part, st.p[0], st.p[1], st.p[2], st.v[0], st.v[1], st.v[2], sev, {
        q: [...this.q], w: ww, pivot: [...ps.pivot], centroid: [...c], bounds: ps.bounds.map((b) => [...b]), mass: m,
      });
    }

    _destroy(reason) {
      const D = this.damage;
      if (D.destroyed) return;
      D.destroyed = true;
      this.crashed = reason;
      if (this._maxImpact > (this.spec.fireImpact || 120000)) D.engine = 'fire';
      else if (D.engine === 'ok') D.engine = 'seized';
      this._propDead = true;
      this._event('impact', 'fuselage', this.pos[0], this.pos[1], this.pos[2], this.vel[0], this.vel[1], this.vel[2], 1, { damage: 'destroyed' });
    }

    // env: { groundAt(x, z) -> { height, water, grass, surface }, wind: [x,y,z] m/s, rain (0..1, optional) }
    step(dt, env) {
      if (this.atRest) return;
      this.time += dt;
      const spec = this.spec, c = this.controls, D = this.damage;
      const q = this.q, qi = quat.conjugate(q);
      const rho = FS.airDensity(this.pos[1]);

      // --- Actuators ---
      // Trimmable horizontal stabilizer (jet): trim moves the stab, the elevator keeps its full travel.
      const stabTrim = spec.stabTrim || 0, tab = spec.trimTabs; // tab: [aileron, rudder] trim authority (light twins)
      const pitchCmd = stabTrim ? clamp(c.pitch, -1, 1) : clamp(c.pitch + c.trim, -1, 1);
      this.surf.elevator = approach(this.surf.elevator, pitchCmd, 5 * dt);
      this.surf.aileron = approach(this.surf.aileron, tab ? clamp(c.roll + (c.aileronTrim || 0) * tab[0], -1, 1) : c.roll, 5 * dt);
      this.surf.rudder = approach(this.surf.rudder, tab ? clamp(c.yaw + (c.rudderTrim || 0) * tab[1], -1, 1) : c.yaw, 4 * dt);
      if (stabTrim) this.surf.stab = c.trim * stabTrim; // deg, + = nose-up trim (stab leading edge down)
      if (this.flapMotor !== false) this.flap = approach(this.flap, c.flaps, dt / (spec.flapTime || 7));
      const jet = !!spec.jet;
      // enh = a systems module drives the engine; it also enables the extra realism effects below (always on for jets).
      const enh = jet || this.enginePower !== undefined;
      if (!enh) this.power = approach(this.power, this._propDead ? 0 : c.throttle, dt * 1.2);
      if (spec.gearTransit && this.hydraulics !== false) {
        // gear handle -> gear; the squat switch blocks retraction while weight is on the wheels
        const tgt = c.gear > 0.5 ? 1 : 0;
        if (!(tgt < this.gearPos && this.wow)) this.gearPos = approach(this.gearPos, tgt, dt / spec.gearTransit);
      }
      if (spec.speedbrake && this.hydraulics !== false) {
        this.speedbrakePos = approach(this.speedbrakePos, clamp(c.speedbrake || 0, 0, 1), dt / (spec.speedbrake.time || 1.5));
      }

      const F = [0, 0, 0]; // body frame force
      const M = [0, 0, 0]; // body frame torque
      const addForce = (f, r) => {
        F[0] += f[0]; F[1] += f[1]; F[2] += f[2];
        const t = vec3.cross(r, f);
        M[0] += t[0]; M[1] += t[1]; M[2] += t[2];
      };

      const airWorld = vec3.sub(this.vel, env.wind || [0, 0, 0]);
      const vb = quat.rotate(qi, airWorld); // velocity through the air, body frame
      const tas = vec3.length(vb);
      const mach = (this.mach = tas / FS.speedOfSound(this.pos[1]));

      let swirl = 0, slipExtra = 0;
      if (jet) {
        // --- Jet engines: thrust along -Z at each engine (asymmetric thrust yaws). No prop effects. ---
        this._jets(dt, rho, mach, addForce);
        const tp = spec.turboprop, sh = this.propShaft; // turboprop on the jet branch (G 120TP): slipstream, swirl, torque, P-factor, gyroscopic moment
        if (tp && sh) {
          const A = Math.PI * (spec.propDiameter / 2) ** 2, vA = Math.max(0, -vb[2]), T = this.thrust, om = (sh.rpm * Math.PI) / 30, Q = om > 20 ? sh.power / om : 0;
          slipExtra = (2 * Math.max(0, T)) / (rho * A);
          swirl = (0.025 * Q) / (rho * A * Math.max(0.5 * (vA + Math.sqrt(vA * vA + slipExtra)), 3) * 0.6);
          M[2] += tp.torque * Q; // clockwise propeller: rolls left (part of it is recovered by the swirl on the wing)
          M[1] += tp.pFactor * Math.max(0, T) * smooth(60, 15, vA);
          const H = tp.inertia * om; M[0] += this.w[1] * H; M[1] -= this.w[0] * H; // precession: pitching up yaws right
          this.propAngle += om * dt;
        }
      } else {
      // --- Propeller: power-limited thrust with a static limit (momentum theory blend) ---
      const vAxial = Math.max(0, -vb[2]);
      let P, thrust;
      const diskArea = Math.PI * (spec.propDiameter / 2) ** 2;
      if (!enh) {
        P = spec.maxPower * this.power * (rho / 1.225);
        thrust = (P * 0.8) / Math.sqrt(vAxial * vAxial + 41 * 41);
        const rpmTarget = this._propDead ? 0 : Math.min(spec.maxRPM + 100, 650 + 1850 * Math.sqrt(this.power) * (0.86 + vAxial / 400) + vAxial * 4);
        this.rpm = approach(this.rpm, rpmTarget, (this._propGround ? 9000 : 900) * dt);
      } else {
        // Engine/prop torque balance: combustion torque + starter - prop absorption - friction/compression.
        const pr = spec.prop;
        let omega = (this.rpm / 60) * 2 * Math.PI;
        const Qprop = this.propTorque(this.rpm, vAxial, rho);
        const Qeng = Math.min(900, (clamp(this.enginePower, 0, 1.2) * spec.grossPower) / Math.max(omega, 15));
        const drive = Qeng + (this.starterTorque || 0) - Qprop;
        // friction + (when not firing) compression/pumping drag that stops a dead engine quickly
        // (+ blades digging into the ground after a prop strike)
        const fric = pr.fric0 + (pr.fric1 * this.rpm) / 2700 + (this.engineRunning === false ? pr.compression : 0) + this._propGround;
        if (D.engine !== 'ok' && D.engine !== undefined) omega = 0; // seized
        else if (omega < 0.5 && drive < pr.breakaway + this._propGround) omega = 0; // static friction / compression holds the prop
        else omega = Math.max(0, omega + ((drive - fric) / pr.inertia) * dt);
        this.rpm = (omega * 60) / (2 * Math.PI);
        const Pabs = Qprop * omega; // < 0 = windmilling, the air drives the engine
        // efficiency rises a little with airspeed (stalled blades at static, unloaded in cruise)
        let eta = 0.8 * (1 + 0.08 * smooth(8, 40, vAxial));
        if (D.prop === 'bent') eta *= 0.45;
        thrust = Pabs >= 0 ? (Pabs * eta) / Math.sqrt(vAxial * vAxial + pr.v0 * pr.v0) : Pabs / (0.6 * Math.max(vAxial, 5));
        thrust -= 0.5 * rho * vAxial * vAxial * 0.12 * clamp(1 - this.rpm / 150, 0, 1); // stopped prop drag
        P = Math.max(0, Pabs);
        this.power = approach(this.power, P / spec.maxPower, dt * 3);
        this.shaftPower = Pabs;
        // Slipstream swirl (clockwise seen from behind) hits the left side of the fin: left-turning tendency.
        const vDisk = 0.5 * (vAxial + Math.sqrt(vAxial * vAxial + (2 * Math.max(0, thrust)) / (rho * diskArea)));
        swirl = (0.025 * (P / Math.max(omega, 20))) / (rho * diskArea * Math.max(vDisk, 3) * 0.6); // ≈ 2-3° at the fin, full power static
      }
      addForce([0, 0, -thrust], [0, 0, -1.8]);
      // Engine torque rolls left, P-factor yaws left at high power / low speed
      M[2] += 0.0004 * P;
      M[1] += thrust * (this.enginePower === undefined ? 0.035 : 0.015) * smooth(60, 15, vAxial); // P-factor (classic value kept bit-identical)
      slipExtra = (2 * Math.max(0, thrust)) / (rho * diskArea); // extra v^2 in the prop slipstream
      this.propAngle += (this.rpm / 60) * 2 * Math.PI * dt;
      this.thrust = thrust;
      }

      // --- Lifting surfaces ---
      // Ground effect: within about a wingspan of the ground the wing gains lift and loses induced drag.
      const gc = env.groundAt(this.pos[0], this.pos[2]);
      const geS = spec.groundEffect, geH = geS ? geS.h : 1.32, geSpan = geS ? geS.span : 9;
      const agl = this.pos[1] - geH - gc.height;
      const ge = clamp(1 - agl / geSpan, 0, 1) ** 2;
      let wingCL = 0, wingArea = 0, liftL = 0, liftR = 0;
      const wb = this.w, gu = env.gust, wa = gu ? [wb[0] + gu[0], wb[1] + gu[1], wb[2] + gu[2]] : wb; // gust: rotation of the air over the airframe (sim/feel.js)
      // jet: compressibility (lift slope, wave drag, high-Mach stall / buffet, Mach tuck), flap curve, spoilers
      const MS = jet ? spec.mach : null, fe = spec.flapEffect, sb = spec.speedbrake, dwAR = spec.downwashAR || 7.4;
      const beta2 = Math.max(1 - mach * mach, 0.1);
      for (const s of this.surfaces) {
        if (s.detached) continue;
        let v = vec3.add(vb, vec3.cross(wa, s.pos));
        if (s.propwash) {
          const vf = Math.max(0, -v[2]);
          v = [v[0], v[1], v[2] - (Math.sqrt(vf * vf + s.propwash * slipExtra) - vf)];
          if (s.vertical && swirl) v[0] -= swirl; // air moving to the right at the fin -> yaw left
        }
        v = vec3.sub(v, vec3.scale(s.span, vec3.dot(v, s.span))); // ignore spanwise flow
        const V2 = vec3.dot(v, v);
        if (V2 < 0.25) {
          s.alpha = 0;
          continue;
        }
        let alpha = Math.atan2(-vec3.dot(v, s.normal), vec3.dot(v, s.fwd));
        if (s.downwash && wingArea > 0) {
          if (s.downwash === true) alpha -= (2 * (wingCL / wingArea)) / (Math.PI * 7.4) * smooth(0.6, 0.2, Math.abs(alpha));
          else alpha -= (s.downwash * (1 - ((geS && geS.tail) || 0) * ge) * 2 * (wingCL / wingArea)) / (Math.PI * dwAR) * smooth(0.6, 0.2, Math.abs(alpha)); // T-tail: < 1; close to the ground the tail sees less downwash (groundEffect.tail): the nose gets heavy in the flare
        }
        if (s.elevator && stabTrim) alpha -= c.trim * stabTrim * DEG; // trim > 0 = stab leading edge down = nose up

        let dCL = 0, stallAngle = s.stall * DEG, cm = s.cm0, cd0 = s.cd0;
        if (s.flap) {
          if (fe) {
            // spec-driven flaps; curve: most of the lift in the first half of the travel, the drag at the end
            const fl = fe.curve ? Math.sin((this.flap * Math.PI) / 2) : this.flap, fd = fe.curve ? this.flap * this.flap : this.flap;
            dCL += fe.cl * fl;
            stallAngle -= fe.stall * DEG * fl;
            cm -= fe.cm * fl;
            cd0 += fe.cd * fd;
          } else {
            dCL += 1.1 * this.flap;
            stallAngle -= 3 * DEG * this.flap;
            cm -= 0.1 * this.flap;
            cd0 += 0.07 * this.flap;
          }
        }
        if (s.spoiler && this.speedbrakePos > 0) {
          // spoilers / speedbrakes: lift dump + drag on the panels they sit on
          dCL -= sb.liftDump * this.speedbrakePos;
          cd0 += sb.cd * this.speedbrakePos;
          cm += (sb.cm || 0) * this.speedbrakePos;
        }
        let kM = 0;
        if (MS) {
          // compressibility: lift-curve slope rise (swept-wing Prandtl-Glauert / DATCOM form, = 1 at M 0),
          // drag-divergence wave drag (Lock 4th-power law, Mcrit falls with CL), lower stall / buffet AoA,
          // nose-down Mach tuck from the wing
          const AR = s.AR, t2 = Math.tan((s.sweep || 0) * DEG) ** 2;
          kM = (2 + Math.sqrt(AR * AR * (1 + t2) + 4)) / (2 + Math.sqrt(AR * AR * (beta2 + t2) + 4));
          if (MS.wave) {
            // supersonic airframe (spec.mach.wave): supersonic lift slope 4 / sqrt(M^2 - 1) (thin-wing theory),
            // the wave drag itself is one airframe term in _jetAero
            if (mach > 1) kM = Math.min(kM, 4 / Math.sqrt(Math.max(mach * mach - 1, 0.05)) / ((2 * Math.PI * AR) / (AR + 2)));
          } else {
            const mcr = (s.side ? MS.mcr : MS.mcrTail || MS.mcr + 0.04) - 0.1 * Math.abs(s.cl || 0);
            if (mach > mcr) cd0 += 20 * (mach - mcr) ** 4;
          }
          if (s.side) {
            stallAngle -= MS.stall * DEG * smooth(0.35, 0.85, mach);
            cm -= MS.tuck * smooth(0.74, 0.88, mach);
          }
        }
        if (s.aileron) {
          dCL += 0.42 * this.surf.aileron * s.aileron;
          if (enh) cd0 += 0.014 * Math.max(0, this.surf.aileron * s.aileron); // down-aileron profile drag: adverse yaw
        }
        if (enh && s.side) {
          // Uncoordinated stall: in a skid/slip the wing on the downwind side reaches its critical angle
          // first (fuselage blanking), plus a small built-in asymmetry -> wing drop, incipient spin.
          const beta = tas > 5 ? Math.asin(clamp(vb[0] / tas, -1, 1)) : 0;
          stallAngle -= 0.25 * beta * -s.side + (s.side < 0 ? 0.35 * DEG : 0);
          if (s.flap) cm += FLAP_BALLOON * this.flap;
        }
        if (s.elevator) dCL += (s.elevator === true ? -0.75 : -s.elevator) * this.surf.elevator;
        if (s.rudder) dCL += (s.rudder === true ? -0.55 : -s.rudder) * this.surf.rudder;
        if (s.damaged) { dCL *= 0.6; stallAngle -= 3 * DEG; cd0 += 0.03; } // bent / torn skin, jammed controls
        s.stallNow = stallAngle;
        const co = coefficients({ ...s, cd0, AR: s.side ? s.AR * (1 + (geS && geS.k != null ? geS.k : 1.5) * ge) : s.AR }, alpha, dCL, stallAngle, kM);
        let cl = co.cl;
        if (s.damaged) cl *= 0.82;

        const qd = 0.5 * rho * V2 * s.area;
        const vhat = vec3.scale(v, 1 / Math.sqrt(V2));
        const ldir = vec3.normalize(vec3.sub(s.normal, vec3.scale(vhat, vec3.dot(s.normal, vhat))));
        const f = vec3.add(vec3.scale(ldir, cl * qd), vec3.scale(vhat, -co.cd * qd));
        addForce(f, s.pos);
        const pm = cm * qd * s.chord * (1 - co.stalled);
        M[0] += s.span[0] * pm; M[1] += s.span[1] * pm; M[2] += s.span[2] * pm;

        s.alpha = alpha;
        s.cl = cl;
        s.stalled = co.stalled;
        if (s.side) {
          wingCL += cl * s.area;
          wingArea += s.area;
          if (s.side < 0) liftL += f[1]; else liftR += f[1];
        }
      }
      this.alpha = (this.surfaces[0].alpha + this.surfaces[2].alpha) / 2;
      this._wingOverload(dt, liftL, liftR);

      // --- Fuselage parasite drag (per body axis) ---
      if (tas > 0.1) {
        const cda = spec.fuselageCdA;
        const k = -0.5 * rho * tas;
        addForce([k * vb[0] * cda[0], k * vb[1] * cda[1], k * vb[2] * (cda[2] + (this.extraCdA || 0))], this._fusPos); // extraCdA: cowl flaps (Baron 58)
        if (jet) this._jetAero(rho, tas, vb, addForce, M);
      }

      // --- Ground & water contacts ---
      const wWorld = quat.rotate(q, wb);
      const near = this.pos[1] - gc.height < 12;
      this.contacts.length = 0;
      this._nc = 0;
      this.scraping = false;
      const m = spec.mass + (enh ? this.massDelta || 0 : 0) - (this._lostMass > 0 ? this._lostMass : 0);
      const I = this._inertia;
      const Wg = [0, 0, 0], Wm = [0, 0, 0]; // extra world-frame force / torque (enh gear, water)
      let maxSink = 0, tireContact = false;
      if (!enh) {
        // Classic spring/friction gear (bit-identical to the pre-systems model while nothing breaks).
        const up = [0, 1, 0];
        const ground = (p) => env.groundAt(p[0], p[2]);
        const nose = quat.rotate(q, [0, 0, -1]);
        this.onGround = false;
        spec.gear.forEach((g, i) => {
          const st = this.gearState[i];
          st.contact = false;
          st.compression = 0;
          st.load = 0;
          if (D[GEAR_KEYS[i]] === 'collapsed') return;
          const gp = this._gearPos[i];
          const r = quat.rotate(q, gp);
          const p = vec3.add(this.pos, r);
          const gr = ground(p);
          const depth = gr.height - p[1];
          if (gr.water) return;
          st.contact = depth > 0;
          st.compression = Math.max(0, depth);
          if (depth <= 0) return;
          const vp = vec3.add(this.vel, vec3.cross(wWorld, r));
          maxSink = Math.min(maxSink, vp[1]);
          if (depth > 0.5) return this._setGear(i, 'collapsed', 1);
          const Fn = Math.max(0, g.k * depth - g.c * vp[1]);
          st.load = Fn;
          this.onGround = true;
          // Wheel rolling direction on the ground plane
          let fwd = nose;
          if (g.steer) {
            const s = this.surf.rudder * 14 * DEG * smooth(40, 5, tas); // > 0 = turn right
            fwd = quat.rotate(q, [Math.sin(s), 0, -Math.cos(s)]);
          }
          fwd = vec3.normalize([fwd[0], 0, fwd[2]]);
          const side = vec3.cross(fwd, up);
          const vLong = vec3.dot(vp, fwd), vLat = vec3.dot(vp, side);
          const roll = (gr.grass ? 0.06 : 0.018) + this._gearDrag[i];
          const brake = g.brake ? Math.max(c.brake, c.parkingBrake ? 1 : 0) * 0.7 : 0;
          const fLong = -clamp(vLong / 0.25, -1, 1) * (roll + brake) * Fn;
          const fLat = -clamp(vLat / 0.2, -1, 1) * 0.85 * Fn;
          const fw = [up[0] * Fn + fwd[0] * fLong + side[0] * fLat, Fn + fwd[1] * fLong + side[1] * fLat, up[2] * Fn + fwd[2] * fLong + side[2] * fLat];
          addForce(quat.rotate(qi, fw), gp);
          st.slip = Math.abs(vLat);
          this._gearLoadCheck(i, dt, Fn, fLat, fLong, depth > 0.45);
          this._contact('tire', p[0], gr.height, p[2], st.slip, Fn, gr.surface || (gr.grass ? 'grass' : 'asphalt'), g.name);
        });
        tireContact = this.onGround;
      } else if (near) {
        tireContact = this._tires(dt, env, q, qi, wWorld, tas, Wg, Wm);
        maxSink = this._maxSink;
        this.onGround = tireContact;
      } else {
        this.onGround = false;
        for (const st of this.gearState) { st.contact = false; st.compression = 0; st.load = 0; st.air += dt; st.omega *= 1 - 0.3 * dt; }
      }
      if (enh) for (const st of this.gearState) st.spin = (st.spin + st.omega * dt) % (2 * Math.PI);
      this.wow = tireContact;

      if (near) {
        if (spec.propHub) this._propStrikeCheck(dt, env, q, qi, wWorld); // jets have no prop-strike hardpoint
        else this._propGround = 0;
        this._collectHull(env, q, qi, wWorld, gc.height);
        if (gc.water || this._waterNear) this._water(dt, env, q, wWorld, m, I, Wg, Wm);
        else this._inWater = false;
      } else {
        this._propGround = 0;
        this._inWater = false;
        this._waterNear = false;
        for (const hs of this._hullState) hs.contact = false;
      }
      if (Wg[0] || Wg[1] || Wg[2] || Wm[0] || Wm[1] || Wm[2]) {
        const fb = qrot(qi, Wg[0], Wg[1], Wg[2], this._t3);
        F[0] += fb[0]; F[1] += fb[1]; F[2] += fb[2];
        const mb = qrot(qi, Wm[0], Wm[1], Wm[2], this._t3);
        M[0] += mb[0]; M[1] += mb[1]; M[2] += mb[2];
      }
      const anyGround = tireContact || this._nc > 0;
      if (anyGround && !this._wasOnGround && this.time > 1) this.touchdown = { vs: maxSink, time: this.time };
      this._wasOnGround = anyGround;
      if (enh || this._nc) this.onGround = this.onGround || this._nc > 0;
      this._bounceCheck(tireContact);

      // --- External forces (carrier catapult shuttle, arresting wire): fm.ext = [{ f: world N, p: body point }] ---
      if (this.ext) {
        for (const e of this.ext) {
          const fb = qrot(qi, e.f[0], e.f[1], e.f[2], this._t3b);
          addForce([fb[0], fb[1], fb[2]], e.p || [0, 0, 0]);
        }
      }

      // --- Integrate ---
      const Fworld = quat.rotate(q, F);
      this.accelBody = vec3.scale(F, 1 / m); // specific force felt by the pilot (no gravity)
      this.vel[0] += (Fworld[0] / m) * dt;
      this.vel[1] += (Fworld[1] / m - 9.81) * dt;
      this.vel[2] += (Fworld[2] / m) * dt;
      if (this._lostMass > 0) {
        // CG moved away from the body origin: gravity now produces a torque about it
        const g = qrot(qi, 0, -G * m, 0, this._t3), cg = this._cg;
        M[0] += cg[1] * g[2] - cg[2] * g[1];
        M[1] += cg[2] * g[0] - cg[0] * g[2];
        M[2] += cg[0] * g[1] - cg[1] * g[0];
      }
      // systems-supplied body torque (N m, opt-in; Concorde: fuel-transfer CG vs the Mach CG schedule)
      const xm = this.extMoment;
      if (xm) { M[0] += xm[0] || 0; M[1] += xm[1] || 0; M[2] += xm[2] || 0; }
      const Iw = [I[0] * wb[0], I[1] * wb[1], I[2] * wb[2]];
      const gyro = vec3.cross(wb, Iw);
      for (let k = 0; k < 3; k++) wb[k] += ((M[k] - gyro[k]) / I[k]) * dt;
      if (this._nc) this._solveHull(dt, m, I, qi);
      if (D.destroyed || this._nc > 1 || this._inWater) this._settle(dt);
      for (let k = 0; k < 3; k++) this.pos[k] += this.vel[k] * dt;
      this.q = quat.integrateBody(q, wb, dt);
      if (!(Number.isFinite(this.pos[0] + this.pos[1] + this.pos[2] + wb[0] + wb[1] + wb[2] + this.q[3]))) {
        // never propagate NaN: freeze the airframe where it was
        this.pos = [...this._lastPos];
        this.q = [...this._lastQ];
        this.vel = [0, 0, 0];
        this.w = [0, 0, 0];
      } else {
        for (let k = 0; k < 3; k++) this._lastPos[k] = this.pos[k];
        for (let k = 0; k < 4; k++) this._lastQ[k] = this.q[k];
      }
      this._postStep(dt);
    }

    // --- Jet engines: per-engine thrust (N) along body -Z at spec.engines[i].pos. Source: fm.jetThrust from the
    // systems (JetSystems), else a built-in spool model driven by fm.controls.throttle (idle 4 %, ~6 s idle -> TO).
    _jets(dt, rho, mach, addForce) {
      const E = this.spec.engines, D = this.damage, ext = this.jetThrust, sp = this._spool;
      const dead = D.engine === 'seized' || D.engine === 'fire';
      const lapse = (this.spec.thrustLapse || FS.jetLapse)(rho, mach); // spec.thrustLapse: own engine (Concorde: ram-compression turbojet)
      let total = 0, maxT = 0, n1 = 0;
      for (let i = 0; i < E.length; i++) {
        const e = E[i];
        let T;
        if (ext) T = +ext[i] || 0;
        else {
          const tgt = dead ? 0 : 0.04 + 0.96 * clamp(this.controls.throttle, 0, 1);
          // spool: slow out of idle, quick near the top (first order, time constant 2.6 s .. 0.7 s)
          sp[i] += (tgt - sp[i]) * Math.min(1, dt / (2.6 - 1.9 * sp[i]));
          T = e.maxThrust * sp[i] * lapse;
        }
        if (dead || !Number.isFinite(T)) T = 0;
        addForce([0, 0, -T], e.pos);
        total += T;
        maxT += e.maxThrust;
        n1 += ext ? clamp(Math.abs(T) / (e.maxThrust * Math.max(lapse, 0.05)), 0, 1) : sp[i];
      }
      this.thrust = total;
      this.power = clamp(total / maxT, 0, 1);
      if (!ext || this.n1 === undefined) {
        // cosmetic rpm (contract: rpm = N1 % x 27) when the systems do not provide one
        const f = n1 / E.length;
        this._n1Est = dead ? 0 : 50 + 50 * Math.pow(f, 0.6);
        this.rpm = this._n1Est * 27;
      }
    }

    // --- Jet airframe extras: fuselage Munk moments (destabilising), landing gear + gear door drag.
    _jetAero(rho, tas, vb, addForce, M) {
      const spec = this.spec, q = 0.5 * rho * tas * tas;
      const mk = spec.munk;
      if (mk) {
        const a = Math.atan2(-vb[1], Math.max(-vb[2], 1e-3)), b = Math.asin(clamp(vb[0] / tas, -1, 1));
        M[0] += q * mk[0] * Math.sin(2 * clamp(a, -0.8, 0.8));
        M[1] += q * mk[1] * Math.sin(2 * clamp(b, -0.8, 0.8));
      }
      const rd = spec.rateDamp, ref = spec.ref;
      if (rd && ref) {
        // extra rate damping not produced by the surfaces themselves (downwash lag Cm_alpha_dot, fuselage / nacelle
        // wakes): nondimensional Cmq, Cnr, Clp on top of the per-surface damping
        const w = this.w, k = 0.25 * rho * tas * ref.area;
        M[0] += k * ref.chord * ref.chord * rd[0] * w[0];
        M[1] += k * ref.span * ref.span * rd[1] * w[1];
        M[2] += k * ref.span * ref.span * rd[2] * w[2];
      }
      const wv = spec.mach && spec.mach.wave;
      if (wv && ref) {
        // transonic / supersonic wave drag of the whole airframe (area rule): rises from Mdd to a peak just past
        // M 1 and settles to `sup` x peak at high Mach (falls like 1 / sqrt(M^2 - 1) toward that floor)
        const M = this.mach;
        let cdw = 0;
        if (M > wv.mdd) {
          if (M < wv.mPeak) cdw = wv.peak * smooth(wv.mdd, wv.mPeak, M);
          else cdw = wv.peak * (wv.sup + (1 - wv.sup) * Math.min(1, Math.sqrt((wv.mPeak * wv.mPeak - 1) / Math.max(M * M - 1, 1e-4))));
        }
        if (cdw > 0) {
          const k = (-q * ref.area * cdw) / tas;
          addForce([k * vb[0], k * vb[1], k * vb[2]], this._fusPos);
        }
        this.waveCd = cdw;
      }
      const gp = this.gearPos;
      if (spec.gearCdA && gp > 0) {
        // legs + wheels ∝ extension, doors hang open in the airflow during transit
        const cda = spec.gearCdA * gp + (spec.doorCdA || 0) * (gp < 0.98 ? Math.sin(Math.PI * gp) : 0);
        const k = (-q * cda) / tas;
        addForce([k * vb[0], k * vb[1], k * vb[2]], spec.gearDragPos || [0, -1, 0]);
      }
    }

    // --- Systems-mode tires: strut models + slip tire friction + wheel spin. Returns true if any tire touches.
    _tires(dt, env, q, qi, wWorld, tas, Wg, Wm) {
      const spec = this.spec, c = this.controls, D = this.damage, T = this._t3;
      const pos = this.pos, vel = this.vel;
      let any = false;
      this._maxSink = 0;
      // body up in world: tires only work right-side up
      const upY = qrot(q, 0, 1, 0, T)[1];
      // nose wheel steering through the pedal linkage, shimmy damper = first-order lag
      const ns = spec.steer; // { deg, v0, v1 }: full authority below v0, none above v1 (m/s TAS)
      // pushback tug (this.tow = { steer: rad, + = nose wheel right → tail swings right; speed: m/s, + = backward }):
      // the towbar turns the castoring nose wheel (steering disconnected) and the tug pushes / holds at the axle
      const tow = this.tow;
      let steerCmd = tow ? clamp(tow.steer || 0, -1.1, 1.1)
        : (ns ? this.surf.rudder * ns.deg * DEG * smooth(ns.v1, ns.v0, tas) : this.surf.rudder * 14 * DEG * smooth(40, 5, tas)) + this._gearToe[0];
      if (ns && ns.g && !tow) { // jets on tall, narrow legs: never more wheel angle than a turn of ns.g needs at this speed, else full pedal tips them over
        const L = Math.abs(spec.gear[0].pos[2] - spec.gear[1].pos[2]), m = Math.atan((L * ns.g * G) / Math.max(1, tas * tas));
        steerCmd = clamp(steerCmd, -m, m);
      }
      this._steer += (steerCmd - this._steer) * Math.min(1, dt / (tow ? 0.5 : 0.06));
      const wet = clamp(env.rain || env.wet || 0, 0, 1);
      // retractable gear: the wheels only carry load when down and locked; a gear caught in transit collapses
      const unlocked = spec.gearTransit && this.gearPos < 0.98;
      const FnMax = spec.tireFnMax || 160000;
      for (let i = 0; i < spec.gear.length; i++) {
        const g = spec.gear[i], st = this.gearState[i], gp = this._gearPos[i];
        st.contact = false; st.compression = 0; st.load = 0; st.slip = 0;
        if (D[GEAR_KEYS[i]] === 'collapsed' || upY < 0.3) { st.air += dt; st.omega *= 1 - 0.3 * dt; continue; }
        if (unlocked) {
          st.air += dt; st.omega *= 1 - 0.3 * dt;
          if (this.gearPos > 0.1) {
            // tire of a partially extended leg (it swings up into the well as gearPos -> 0)
            qrot(q, gp[0], gp[1] + (1 - this.gearPos) * (spec.gearRetractRise || 0.6), gp[2], T);
            const px = pos[0] + T[0], py = pos[1] + T[1], pz = pos[2] + T[2];
            const gr = env.groundAt(px, pz);
            if (!gr.water && gr.height > py) {
              const vy = vel[1] + (wWorld[2] * T[0] - wWorld[0] * T[2]);
              this._setGear(i, 'collapsed', clamp(0.45 + -vy / 4, 0.45, 1));
            }
          }
          continue;
        }
        const R = g.radius;
        qrot(q, gp[0], gp[1] + R, gp[2], T); // axle, relative to CG (world axes)
        const rx = T[0], ry = T[1] - R, rz = T[2]; // tire contact patch (straight below the axle)
        const px = pos[0] + rx, py = pos[1] + ry, pz = pos[2] + rz;
        const gr = env.groundAt(px, pz);
        const depth = gr.height - py + (env.rough ? env.rough(px, pz, gr) : 0);
        if (gr.water || depth <= 0) { st.air += dt; st.omega *= 1 - 0.3 * dt; continue; }
        // contact point velocity
        const vx = vel[0] + (wWorld[1] * rz - wWorld[2] * ry);
        const vy = vel[1] + (wWorld[2] * rx - wWorld[0] * rz);
        const vz = vel[2] + (wWorld[0] * ry - wWorld[1] * rx);
        const rate = -vy; // compression rate
        let Fn;
        if (g.oleo) {
          const o = g.oleo, x1 = o.preload / o.tireK;
          if (depth < x1) Fn = o.tireK * depth + 300 * rate;
          else {
            const s = depth - x1, S = o.stroke;
            Fn = o.preload * Math.pow(S / Math.max(S - s, 0.08 * S), o.gamma) + (o.kBottom || 4e5) * Math.max(0, s - 0.92 * S);
            const cc = rate > 0 ? o.cc : o.cr;
            Fn += (cc[0] + cc[1] * Math.abs(rate)) * rate * smooth(0, x1, depth - x1 * 0.5);
          }
        } else {
          const sp = g.spring;
          // the spring-steel leg flexes outward: the tire scrubs sideways while the strut works, which
          // acts as Coulomb (hysteresis) damping on top of the small structural damping
          const Fs = sp.k * depth + sp.k3 * depth * depth * depth;
          Fn = Fs * (1 + sp.hyst * Math.tanh(rate / 0.25)) + sp.c * rate;
        }
        Fn = clamp(Fn, 0, FnMax);
        if (Fn <= 0) { st.air += dt; continue; }
        any = true;
        if (st.air > 0.3) {
          // first contact of this wheel after being airborne: touchdown (the tire skids until spun up)
          this._event('touchdown', g.name, px, gr.height, pz, vx, vy, vz, clamp(-vy / 4.5, 0, 1), { vs: vy });
        }
        st.air = 0;
        this._maxSink = Math.min(this._maxSink, vy);
        st.contact = true;
        st.compression = depth;
        st.load = Fn;
        // wheel heading on the ground plane
        const steer = g.steer ? this._steer : this._gearToe[i];
        qrot(q, Math.sin(steer), 0, -Math.cos(steer), T);
        let fx = T[0], fz = T[2];
        const fl = Math.hypot(fx, fz);
        if (fl < 1e-3) continue;
        fx /= fl; fz /= fl;
        const sx = -fz, sz = fx; // right side
        const vLong = vx * fx + vz * fz, vLat = vx * sx + vz * sz;
        // surface friction
        const sk = surfKey(gr), t = TIRE[sk];
        let mu = t[0];
        if (wet) mu *= 1 - (t[3] ? 0.25 : 0.4) * wet;
        const slideR = t[1];
        let crr = t[2] + this._gearDrag[i];
        if (t[3]) crr *= 0.6 + 0.4 * (Fn / g.fStatic); // soft ground: the tire sinks in under load
        // brakes
        let brakeIn = Math.max(c.brake || 0, c.parkingBrake ? 1 : 0);
        if (g.brake) brakeIn = Math.max(brakeIn, (g.pos[0] < 0 ? c.brakeLeft : c.brakeRight) || 0);
        const Tb = g.brake ? brakeIn * Math.sqrt(brakeIn) * g.brakeTorque : 0; // master cylinder: progressive pedal
        // combined slip
        // peak slip ratio / slip angle. The nose wheel is steered through bungee springs and has trail, so
        // under side load it castors into the slip: much lower effective cornering stiffness (keeps the
        // tricycle directionally stable, also when braking moves load onto the nose wheel).
        const Sx = 0.12, Sy = g.steer ? 0.2 : 0.11; // mains peak ~6°; castoring nose wheel a bit softer
        const u = vLong - st.omega * R; // contact patch slip velocity (> 0 = skidding)
        const vden = Math.max(Math.abs(vLong), 1);
        const sxn = u / vden, syn = vLat / Math.max(Math.abs(vLong), 1.5);
        const rr = Math.hypot(sxn / Sx, syn / Sy);
        const fr = rr < 1 ? rr * (2 - rr) : 1 - (1 - slideR) * smooth(1, 4, rr);
        const ksec = rr > 1e-6 ? (fr / rr) * mu * Fn : 2 * mu * Fn;
        // Wheel spin, implicit in omega with the (secant) tire stiffness and the brake as Coulomb torque:
        //   I (w' - w) = c dt (w_eq - w') - B sgn(w'),  c = Kx R^2 / vden,  w_eq = vLong / R,  B = Tb dt
        const Iw = g.wheelI, cdt = ((dt * (ksec / Sx) * R * R) / vden), weq = vLong / R;
        const L0 = Iw * st.omega + cdt * weq, B = (Tb + 0.6) * dt;
        const om = Math.abs(L0) <= B ? 0 : (L0 - Math.sign(L0) * B) / (Iw + cdt);
        const locked = om === 0 && Tb > 0;
        let Fx = (-cdt * (weq - om)) / (R * dt); // ground force on the tire (on the aircraft), along fwd
        let Fy = -(ksec / Sy) * syn;
        st.omega = om;
        const Frr = -crr * Fn * clamp(vLong / 0.3, -1, 1);
        let FL = Fx + Frr;
        // Static friction of a braked (locked) wheel at very low speed: the contact patch sticks to an
        // anchor point (stiff bristle spring) instead of creeping, until the force exceeds peak friction.
        if (locked && Math.hypot(vLong, vLat) < 0.3) {
          if (!st.anchor) st.anchor = [px, pz];
          const dx = px - st.anchor[0], dz = pz - st.anchor[1];
          let ax = -2.5e5 * dx - 3000 * vx, az = -2.5e5 * dz - 3000 * vz;
          const am = Math.hypot(ax, az), cap = mu * Fn;
          if (am > cap) {
            ax *= cap / am; az *= cap / am;
            st.anchor[0] = px + ax / 2.5e5; st.anchor[1] = pz + az / 2.5e5; // slide the anchor
          }
          FL = ax * fx + az * fz;
          Fy = ax * sx + az * sz;
          if (Math.abs(FL * R) > Tb) st.anchor = null; // brake slips: the wheel will turn
        } else st.anchor = null;
        if (tow && g.steer) {
          // tug drawbar force along the wheel heading: speed loop, capped at ~0.3 g of the aircraft weight
          const m = spec.mass + (this.massDelta || 0), cap = 0.3 * m * G;
          FL += clamp((-(tow.speed || 0) - vLong) * m * 4, -cap, cap);
        }
        const u2 = vLong - om * R;
        st.slip = Math.hypot(u2, vLat);
        st.steer = steer;
        const wx = fx * FL + sx * Fy, wy = Fn, wz = fz * FL + sz * Fy;
        Wg[0] += wx; Wg[1] += wy; Wg[2] += wz;
        Wm[0] += ry * wz - rz * wy; Wm[1] += rz * wx - rx * wz; Wm[2] += rx * wy - ry * wx;
        this._contact('tire', px, gr.height, pz, st.slip, Fn, gr.surface || sk, g.name);
        this._gearLoadCheck(i, dt, Fn, Fy, FL, false);
      }
      return any;
    }

    // Strut overload -> bent ('damaged') or 'collapsed'. Side loads are the most dangerous, then drag loads.
    _gearLoadCheck(i, dt, Fn, Fs, Fd, bottomed) {
      const g = this.spec.gear[i], st = this.gearState[i];
      const L = Math.hypot(Fn, 2.2 * Fs, 1.4 * Fd);
      st.loadF += (L - st.loadF) * Math.min(1, dt / 0.012);
      const lim = g.limit, key = GEAR_KEYS[i], state = this.damage[key];
      // a bent strut is weaker on the *next* hard load (not during the same impact that bent it)
      if (state === 'damaged' && st.loadF < 0.4 * lim[0]) st.weak = true;
      const kc = st.weak ? 0.75 : 1;
      if (st.loadF > lim[1] * kc || bottomed) this._setGear(i, 'collapsed', clamp(st.loadF / (lim[1] * 1.5), 0.4, 1));
      else if (st.loadF > lim[0] && state === 'ok') this._setGear(i, 'damaged', clamp(st.loadF / lim[1], 0.2, 0.8));
    }

    _wingOverload(dt, liftL, liftR) {
      // aerodynamic wing bending: limit 3.8 g, ultimate 5.7 g (x1.5); a half wing carries ~W/2 per g
      const W2 = 0.5 * this.spec.mass * G;
      const wl = this._wingLoad, k = Math.min(1, dt / 0.05);
      const L = this.spec.wingLoad || [4.6, -2.2, 7.2, -3.6]; // damage +/-, tear off +/- (half-wing lift / half weight)
      wl[0] += (liftL - wl[0]) * k;
      wl[1] += (liftR - wl[1]) * k;
      for (let s = 0; s < 2; s++) {
        const n = wl[s] / W2, key = s ? 'rightWingInner' : 'leftWingInner';
        if (this.damage[key] === 'detached') continue;
        if (n > L[2] || n < L[3]) this._detach(key, 1);
        else if ((n > L[0] || n < L[1]) && this.damage[key] === 'ok') {
          this._partDmg[key] = Math.max(this._partDmg[key], 0.13);
          this._damagePart(key, 0, 0);
        }
      }
    }

    _propStrikeCheck(dt, env, q, qi, wWorld) {
      const hub = this.spec.propHub, Rp = this.spec.propDiameter / 2, T = this._t3;
      // lowest point of the prop disc (disc = body xy plane at hub z)
      qrot(qi, 0, -1, 0, T);
      const L = Math.hypot(T[0], T[1]);
      const bx = hub[0] + (L > 0.05 ? (Rp * T[0]) / L : 0), by = hub[1] + (L > 0.05 ? (Rp * T[1]) / L : 0);
      qrot(q, bx, by, hub[2], T);
      const px = this.pos[0] + T[0], py = this.pos[1] + T[1], pz = this.pos[2] + T[2];
      const gr = env.groundAt(px, pz);
      const depth = gr.height - py;
      if (depth > 0 && this.rpm > 100) {
        const vx = this.vel[0] + (wWorld[1] * T[2] - wWorld[2] * T[1]);
        const vy = this.vel[1] + (wWorld[2] * T[0] - wWorld[0] * T[2]);
        const vz = this.vel[2] + (wWorld[0] * T[1] - wWorld[1] * T[0]);
        const sev = clamp((depth / 0.08) * (this.rpm / 2200), 0.2, 1) * (gr.water ? 0.5 : 1);
        this._setPropStrike(sev, px, gr.height, pz, vx, vy, vz, !gr.water && this.rpm > 1300 && depth > 0.07);
        this._propGround = (gr.water ? 600 : 2500) + 40000 * depth;
      } else this._propGround = depth > 0 ? 2500 : 0;
    }

    // Find hull points below the ground; prepare impulse contacts.
    _collectHull(env, q, qi, wWorld, gh) {
      const D = this.damage, T = this._t3, pos = this.pos, vel = this.vel;
      const wet = clamp(env.rain || env.wet || 0, 0, 1);
      this._waterNear = false;
      let n = 0;
      for (let i = 0; i < this._hull.length; i++) {
        const h = this._hull[i], hs = this._hullState[i];
        const active = h.gear >= 0 ? D[h.part] === 'collapsed' : h.part === 'fuselage' || D[h.part] !== 'detached';
        if (!active) { hs.contact = false; continue; }
        const b = h.pos;
        qrot(q, b[0], b[1], b[2], T);
        const px = pos[0] + T[0], py = pos[1] + T[1], pz = pos[2] + T[2];
        if (py > gh + 4.5) { hs.contact = false; continue; } // broadphase: well above the local ground
        const gr = env.groundAt(px, pz);
        if (gr.water) { this._waterNear = true; hs.contact = false; continue; }
        const depth = gr.height - py;
        if (depth <= 0) { hs.contact = false; continue; }
        const cs = this._cs[n++];
        cs.i = i;
        cs.rx = b[0]; cs.ry = b[1]; cs.rz = b[2];
        cs.depth = depth;
        const sk = surfKey(gr), mt = METAL[sk] || METAL.asphalt;
        // sliding speed for ploughing
        const vx = vel[0] + (wWorld[1] * T[2] - wWorld[2] * T[1]);
        const vz = vel[2] + (wWorld[0] * T[1] - wWorld[1] * T[0]);
        const vt = Math.hypot(vx, vz);
        cs.mu = mt[0] * (1 - 0.3 * wet) + mt[1] * h.dig * smooth(1, 15, vt);
        cs.slop = 0.01 + 0.07 * (TIRE[sk] ? TIRE[sk][3] : 0);
        cs.x = px; cs.y = gr.height; cs.z = pz;
        cs.surface = gr.surface || sk;
      }
      this._nc = n;
    }

    // Sequential impulses (body frame) for the metal contacts: non-penetration + Coulomb friction cone.
    _solveHull(dt, m, I, qi) {
      const n = this._nc, C = this._cs, w = this.w;
      const vb = qrot(qi, this.vel[0], this.vel[1], this.vel[2], [0, 0, 0]);
      const nb = qrot(qi, 0, 1, 0, [0, 0, 0]), t1 = qrot(qi, 1, 0, 0, [0, 0, 0]), t2 = qrot(qi, 0, 0, 1, [0, 0, 0]);
      const im = 1 / m, i0 = 1 / I[0], i1 = 1 / I[1], i2 = 1 / I[2];
      const K = (cs, d) => {
        const a0 = cs.ry * d[2] - cs.rz * d[1], a1 = cs.rz * d[0] - cs.rx * d[2], a2 = cs.rx * d[1] - cs.ry * d[0];
        return im + a0 * a0 * i0 + a1 * a1 * i1 + a2 * a2 * i2;
      };
      const vdot = (cs, d) => {
        const px = vb[0] + w[1] * cs.rz - w[2] * cs.ry, py = vb[1] + w[2] * cs.rx - w[0] * cs.rz, pz = vb[2] + w[0] * cs.ry - w[1] * cs.rx;
        return px * d[0] + py * d[1] + pz * d[2];
      };
      const apply = (cs, d, l) => {
        const px = d[0] * l, py = d[1] * l, pz = d[2] * l;
        vb[0] += px * im; vb[1] += py * im; vb[2] += pz * im;
        w[0] += (cs.ry * pz - cs.rz * py) * i0;
        w[1] += (cs.rz * px - cs.rx * pz) * i1;
        w[2] += (cs.rx * py - cs.ry * px) * i2;
      };
      for (let j = 0; j < n; j++) {
        const cs = C[j];
        cs.kn = 1 / K(cs, nb); cs.kt1 = 1 / K(cs, t1); cs.kt2 = 1 / K(cs, t2);
        const vn = vdot(cs, nb);
        cs.vn0 = vn;
        const a = vdot(cs, t1), b = vdot(cs, t2);
        cs.vt0 = Math.hypot(a, b);
        const e = vn < -2.5 ? 0.12 : 0;
        cs.bias = Math.max(-e * vn, Math.min(0.6, (0.08 * Math.max(0, cs.depth - cs.slop)) / dt));
        cs.ln = 0; cs.l1 = 0; cs.l2 = 0;
      }
      for (let it = 0; it < 8; it++) {
        for (let j = 0; j < n; j++) {
          const cs = C[j];
          const vn = vdot(cs, nb);
          let ln = Math.max(0, cs.ln + (cs.bias - vn) * cs.kn);
          apply(cs, nb, ln - cs.ln);
          cs.ln = ln;
          const a = vdot(cs, t1), b = vdot(cs, t2);
          let l1 = cs.l1 - a * cs.kt1, l2 = cs.l2 - b * cs.kt2;
          const lm = Math.hypot(l1, l2), lmax = cs.mu * ln;
          if (lm > lmax) { l1 *= lmax / lm; l2 *= lmax / lm; }
          apply(cs, t1, l1 - cs.l1);
          apply(cs, t2, l2 - cs.l2);
          cs.l1 = l1; cs.l2 = l2;
        }
      }
      qrot(this.q, vb[0], vb[1], vb[2], this.vel);
      // damage, events, contact list
      const D = this.damage;
      let eFus = 0;
      for (let j = 0; j < n; j++) {
        const cs = C[j], h = this._hull[cs.i], hs = this._hullState[cs.i];
        const eImp = 0.5 * cs.ln * Math.max(0, -cs.vn0);
        const eFric = Math.hypot(cs.l1, cs.l2) * cs.vt0;
        const fresh = !hs.contact;
        hs.contact = true;
        if (eImp > 400 && (fresh || eImp > 3000) && this.time - hs.t > 0.25) {
          hs.t = this.time;
          this._event('impact', h.part, cs.x, cs.y, cs.z, 0, cs.vn0, 0, clamp(eImp / 40000, 0.05, 1), { point: h.name, energy: eImp });
        }
        if (cs.vt0 > 1.5 && (fresh || this.time - hs.scrapeT > 1)) {
          hs.scrapeT = this.time;
          this._event('scrape', h.part, cs.x, cs.y, cs.z, 0, 0, 0, clamp(cs.vt0 / 30, 0.05, 1), { point: h.name });
        }
        if (h.part === 'fuselage' || h.gear >= 0) eFus += eImp;
        if (eImp > 7000 && /^(spinner|cowl)/.test(h.name) && D.engine === 'ok') { D.engine = 'seized'; this._propDead = true; if (D.prop === 'ok' && this.rpm > 50) this._setPropStrike(0.8, cs.x, cs.y, cs.z, 0, 0, 0, true); }
        this._damagePart(h.part, eImp, eFric, cs.x, cs.y, cs.z);
        if (h.tail && cs.vt0 > 0.5) this.scraping = true;
        this._contact('metal', cs.x, cs.y, cs.z, cs.vt0, cs.ln / dt, cs.surface, h.part);
      }
      this._maxImpact = Math.max(this._maxImpact, eFus);
    }

    // Buoyancy, flooding and hydrodynamic drag of the floats that are in the water.
    _water(dt, env, q, wWorld, m, I, Wg, Wm) {
      const T = this._t3, pos = this.pos, vel = this.vel, D = this.damage;
      let inWater = false, hull = false, decel = 0, surfaceY = 0;
      const im = 1 / m;
      for (let i = 0; i < this._floats.length; i++) {
        const f = this._floats[i], fs = this._floatState[i];
        const active = f.gear >= 0 ? D[f.part] !== 'collapsed' : f.part === 'fuselage' || D[f.part] !== 'detached';
        if (!active) { fs.sub = 0; continue; }
        qrot(q, f.pos[0], f.pos[1], f.pos[2], T);
        const rx = T[0], ry = T[1], rz = T[2];
        const px = pos[0] + rx, py = pos[1] + ry, pz = pos[2] + rz;
        const gr = env.groundAt(px, pz);
        if (!gr.water) { fs.sub = 0; continue; }
        const sub = clamp((gr.height - (py - f.h)) / (2 * f.h), 0, 1);
        const vx = vel[0] + (wWorld[1] * rz - wWorld[2] * ry);
        const vy = vel[1] + (wWorld[2] * rx - wWorld[0] * rz);
        const vz = vel[2] + (wWorld[0] * ry - wWorld[1] * rx);
        if (sub <= 0) { fs.sub = 0; continue; }
        inWater = true;
        surfaceY = gr.height;
        if (f.gear < 0 && sub > 0.08) hull = true;
        if (fs.sub <= 0 && this.time - fs.t > 0.4) {
          const sp = Math.hypot(vx, vy, vz);
          if (sp > 1) {
            fs.t = this.time;
            this._event('splash', f.part, px, gr.height, pz, vx, vy, vz, clamp(Math.max(-vy / 6, sp / 40), 0.05, 1), { point: f.name });
          }
        }
        fs.sub = sub;
        fs.flood = Math.min(1, fs.flood + f.flood * sub * dt * (D.destroyed ? 4 : 1));
        // buoyancy + drag (vertical: slamming / heave damping, horizontal: hull + spray drag)
        const Fb = RHO_W * G * f.vol * sub * (1 - fs.flood);
        const hs = Math.hypot(vx, vz);
        let Fv = -0.5 * RHO_W * f.av * sub * vy * Math.abs(vy) * (vy < 0 ? 1 : 0.5);
        let Fh = 0.5 * RHO_W * f.ah * sub * hs * hs;
        if (f.gear < 0) decel += Math.hypot(Fh, Fv); // slamming load on the airframe (before the stability clamp)
        // never let drag reverse the point's velocity within a step (explicit stability)
        const a0 = ry * 0 - rz * 1, a2 = rx * 1 - ry * 0; // r x up (world) for vertical effective mass
        const kv = im + (a0 * a0 + a2 * a2) / Math.min(I[0], I[2]);
        Fv = clamp(Fv, (-0.5 * Math.abs(vy)) / (kv * dt), (0.5 * Math.abs(vy)) / (kv * dt));
        const kh = im + (ry * ry + rx * rx + rz * rz) / Math.min(I[0], I[1], I[2]) * 0.5;
        Fh = Math.min(Fh, (0.5 * hs) / (kh * dt));
        const fx = hs > 1e-6 ? (-Fh * vx) / hs : 0, fz = hs > 1e-6 ? (-Fh * vz) / hs : 0, fy = Fb + Fv;
        Wg[0] += fx; Wg[1] += fy; Wg[2] += fz;
        Wm[0] += ry * fz - rz * fy; Wm[1] += rz * fx - rx * fz; Wm[2] += rx * fy - ry * fx;
        this._contact('water', px, gr.height, pz, hs, Math.hypot(fx, fy, fz), 'water', f.part);
      }
      this._inWater = inWater;
      if (hull && !this.crashed) this.crashed = 'Suya iniş';
      // hydrodynamic slamming beyond ~10 g breaks the airframe up
      const gs = decel / (m * G);
      if (gs > 10) {
        this._fusDmg += (gs - 10) * dt * 0.4;
        this.damage.fuselage = Math.max(0, 1 - this._fusDmg);
      }
      if (inWater && this.damage.fuselage <= 0.3) this._destroy('Suya çakıldı');
      if (inWater && pos[1] < surfaceY - 6) {
        this.sunk = true;
        this.atRest = true;
        this.vel = [0, 0, 0];
        this.w = [0, 0, 0];
      }
    }

    _bounceCheck(tire) {
      if (tire && !this._tireGround) this._tdTime = this.time; // (re)contact
      if (!tire && this._tireGround && this.time - this._tdTime < 3 && this.vel[1] > 0.15 && !this._nc) {
        this._event('bounce', 'gear', this.pos[0], this.pos[1], this.pos[2], this.vel[0], this.vel[1], this.vel[2], clamp(this.vel[1] / 2.5, 0.05, 1));
      }
      this._tireGround = tire;
    }

    // Slow wrecks / floating airframes: extra damping so they settle instead of micro-jittering.
    _settle(dt) {
      const v = this.vel, w = this.w;
      const sp = Math.hypot(v[0], v[1], v[2]), ws = Math.hypot(w[0], w[1], w[2]);
      if (sp < 0.4 && ws < 0.3) {
        const k = 1 - 4 * dt;
        v[0] *= k; v[1] *= k; v[2] *= k; w[0] *= k; w[1] *= k; w[2] *= k;
      }
    }

    _postStep(dt) {
      const D = this.damage;
      if (!D.destroyed && D.fuselage <= 0.3) this._destroy('Gövde parçalandı');
      const sp = Math.hypot(this.vel[0], this.vel[1], this.vel[2]), ws = Math.hypot(this.w[0], this.w[1], this.w[2]);
      const slow = sp < 0.1 && ws < 0.06 && this.contacts.length && !this._inWater;
      // retractable gear not down and locked + resting on the airframe = gear-up (belly) landing
      const belly = slow && this.spec.gearTransit && this.gearPos < 0.98 && this._nc > 0;
      const serious = slow && (D.destroyed || this.crashed || D.noseGear === 'collapsed' || D.leftGear === 'collapsed' || D.rightGear === 'collapsed' ||
        D.prop === 'bent' || PART_KEYS.some((k) => D[k] === 'detached') || belly);
      if (serious) this._restT += dt;
      else this._restT = 0;
      if (this._restT > 1) {
        this.atRest = true;
        this.vel = [0, 0, 0];
        this.w = [0, 0, 0];
        if (!this.crashed) {
          this.crashed = PART_KEYS.some((k) => D[k] === 'detached') ? 'Parça koptu' :
            belly && D.noseGear === 'ok' && D.leftGear === 'ok' && D.rightGear === 'ok' ? 'Gövde üstü iniş (iniş takımı kapalı)' :
            D.noseGear === 'collapsed' || D.leftGear === 'collapsed' || D.rightGear === 'collapsed' ? 'İniş takımı çöktü' : 'Pervane yere vurdu';
        }
      }
    }

    // Torque (N m) absorbed by the propeller at `rpm`, axial airspeed v (m/s), density rho. Negative = windmilling.
    propTorque(rpm, v, rho) {
      const pr = this.spec.prop, D = this.spec.propDiameter, n = rpm / 60;
      const nD = n * D;
      if (v <= pr.J1 * nD || v < 0.01) return rho * D ** 5 * pr.cq0 * n * n;
      const mu = nD / v; // 1/J
      const stall = 0.08 + 0.92 * smooth(0.35, 0.75, mu);
      return rho * D ** 3 * v * v * pr.cq0 * (mu * mu - pr.c * (1 - pr.J1 * mu) ** 2 * stall);
    }

    // Kept for compatibility: mark the airframe destroyed (it keeps being simulated until it comes to rest).
    _crash(reason) {
      this._destroy(reason);
    }

    // --- Derived instrument data ---
    get forward() { return quat.rotate(this.q, [0, 0, -1]); }
    get up() { return quat.rotate(this.q, [0, 1, 0]); }
    get right() { return quat.rotate(this.q, [1, 0, 0]); }

    instruments(env) {
      const f = this.forward, u = this.up, r = this.right;
      const air = quat.rotate(quat.conjugate(this.q), vec3.sub(this.vel, env.wind || [0, 0, 0]));
      const rho = FS.airDensity(this.pos[1]);
      const ias = Math.max(0, -air[2]) * Math.sqrt(rho / 1.225);
      const pitch = Math.asin(clamp(f[1], -1, 1));
      const bank = Math.atan2(-r[1], u[1]);
      let heading = Math.atan2(f[0], -f[2]) / DEG;
      if (heading < 0) heading += 360;
      const wWorld = quat.rotate(this.q, this.w);
      if (this.spec.jet) {
        // jet: calibrated airspeed (compressible pitot) instead of EAS, Mach, stall warning from the live stall AoA
        const tas = Math.hypot(air[0], air[1], air[2]);
        return {
          ias: FS.casFromTas(Math.max(0, -air[2]), this.pos[1]) * 1.94384,
          tas: tas * 1.94384,
          mach: tas / FS.speedOfSound(this.pos[1]),
          gs: Math.hypot(this.vel[0], this.vel[2]) * 1.94384,
          altitude: this.pos[1] * 3.28084,
          vsi: this.vel[1] * 196.85,
          pitch: pitch / DEG,
          bank: bank / DEG,
          heading,
          turnRate: -wWorld[1] / DEG,
          slip: clamp(this.accelBody[0] / 9.81, -1, 1),
          alpha: this.alpha / DEG,
          stallWarning: ias > 15 && this.surfaces.some((s) => s.side && !s.detached && s.alpha > (s.stallNow ?? s.stall * DEG) - (this.spec.stallWarnMargin ?? 1.5) * DEG),
          rpm: this.rpm,
          gload: this.accelBody[1] / 9.81,
        };
      }
      return {
        ias: ias * 1.94384, // knots
        gs: Math.hypot(this.vel[0], this.vel[2]) * 1.94384,
        altitude: this.pos[1] * 3.28084, // feet MSL
        vsi: this.vel[1] * 196.85, // ft/min
        pitch: pitch / DEG,
        bank: bank / DEG,
        heading,
        turnRate: -wWorld[1] / DEG, // deg/s, + = right
        slip: clamp(this.accelBody[0] / 9.81, -1, 1),
        alpha: this.alpha / DEG,
        stallWarning: this.surfaces.some((s) => s.side && !s.detached && s.alpha > (s.stall - 4.5 - (s.flap ? 3 * this.flap : 0)) * DEG && ias > 3),
        rpm: this.rpm,
        gload: this.accelBody[1] / 9.81,
      };
    }
  }

  FS.FlightModel = FlightModel;
})();
