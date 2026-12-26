// High-detail downhill bike + rider models with working suspension.
//
// Everything is designed in "bike space": bike at rest (with sag), ground at y = 0, forward = -Z, right = +X.
// Parts that move relative to each other (frame, swingarm, fork upper/lower, wheels, shock, arms) are baked
// into separate meshes, each relative to its own pivot, and then driven by a small entity hierarchy.
(function () {
  const DH = window.DH;
  const { geometry: G, mat4, vec3, Entity } = TE;

  // ---------- Geometry constants ----------
  const WHEEL_R = 0.36;
  const TRAVEL = 0.2; // suspension travel, front and rear (m)
  const SAG = 0.06; // compression when just standing on the bike
  const HEAD_ANGLE = 0.471; // fork tilt back from vertical (63° head angle)
  const U = [0, Math.cos(HEAD_ANGLE), Math.sin(HEAD_ANGLE)]; // up the fork
  const FWD = [0, Math.sin(HEAD_ANGLE), -Math.cos(HEAD_ANGLE)]; // perpendicular to fork, pointing forward
  const C0 = [0, WHEEL_R, 0]; // chassis origin (between the axles)

  const P = {
    frontAxle: [0, WHEEL_R, -0.64],
    rearAxle: [0, WHEEL_R, 0.6],
    bb: [0, 0.35, 0.1],
    pivot: [0, 0.47, 0.13],
    shockFrame: [0, 0.66, -0.13],
    shockArm: [0, 0.59, 0.13],
    stayTop: [0, 0.66, 0.25],
  };
  const fork = (t, x = 0, f = 0) => vec3.add(vec3.add(P.frontAxle, vec3.scale(U, t)), [x, FWD[1] * f, FWD[2] * f]);
  P.headBottom = fork(0.58);
  P.barCenter = vec3.add(fork(0.77), [0, 0, -0.05]);
  P.gripCenter = vec3.add(P.barCenter, [0, 0.03, 0.02]);
  const SEAT_DIR = vec3.normalize([0, 0.961, 0.276]);
  const seat = (t) => vec3.add(P.bb, vec3.scale(SEAT_DIR, t));
  const WHEELBASE = P.rearAxle[2] - P.frontAxle[2];

  // Rider pose (bike space). Left foot forward, right foot back, standing in the attack position.
  const R = {
    hip: [0, 0.98, 0.22],
    footL: [-0.1, 0.405, -0.065],
    footR: [0.1, 0.405, 0.265],
    kneeL: [-0.15, 0.76, -0.14],
    kneeR: [0.16, 0.7, 0.05],
    shoulderMid: [0, 1.4, 0.02],
    head: [0, 1.58, -0.1],
  };
  const side = (p, s) => [p[0] * s, p[1], p[2]];
  R.shoulder = (s) => [0.19 * s, 1.4, 0.02];
  R.elbow = (s) => [0.34 * s, 1.21, -0.07];
  R.hand = (s) => [0.33 * s, P.gripCenter[1], P.gripCenter[2]];

  // ---------- Colors ----------
  const PAINT = [1, 1, 1]; // tinted per rider by the entity color
  const BLACK = [0.07, 0.07, 0.08];
  const DARK = [0.16, 0.16, 0.18];
  const SILVER = [0.75, 0.76, 0.78];
  const GOLD = [0.92, 0.66, 0.22];
  const RUBBER = [0.09, 0.09, 0.09];
  const SPRING = [1, 0.42, 0.05];

  // ---------- Base shapes ----------
  const cyl = G.cylinder(0.5, 1, 12);
  const cylLow = G.cylinder(0.5, 1, 6);
  const spokeCyl = G.cylinder(0.5, 1, 4);
  const ball = G.sphere(0.5, 8, 12);
  const box = G.box();

  // Collects parts in bike space, then bakes them relative to a pivot transform.
  function builder() {
    const parts = [];
    const api = {
      add(geo, matrix, color) {
        parts.push({ geo, matrix, color });
        return api;
      },
      tube(a, b, d, color, depth = d, geo = cyl) {
        return api.add(geo, mat4.segment(a, b, d, depth), color);
      },
      axleX(center, length, d, color, geo = cyl) {
        return api.add(geo, mat4.fromTRS(center, [0, 0, Math.PI / 2], [d, length, d]), color);
      },
      ball(center, size, color, rotation = [0, 0, 0]) {
        return api.add(ball, mat4.fromTRS(center, rotation, size), color);
      },
      box(center, size, color, rotation = [0, 0, 0]) {
        return api.add(box, mat4.fromTRS(center, rotation, size), color);
      },
      bake(pivotMatrix) {
        const inv = mat4.invert(pivotMatrix || mat4.identity());
        return G.merge(parts.map((p) => ({ ...p, matrix: mat4.multiply(inv, p.matrix) })));
      },
    };
    return api;
  }
  const at = (p) => mat4.fromTRS(p, [0, 0, 0], [1, 1, 1]);
  const steerPivot = mat4.fromTRS(P.headBottom, [HEAD_ANGLE, 0, 0], [1, 1, 1]);

  // ---------- Frame ----------
  function buildFrame() {
    const paint = builder(), hw = builder();
    const headTop = fork(0.725), headBot = fork(0.575);
    const ttFront = fork(0.69, 0, -0.005), stJoin = seat(0.4);
    const dtFront = fork(0.6, 0, 0.005), dtBack = vec3.add(P.bb, [0, 0.03, -0.035]);

    paint.tube(headBot, headTop, 0.064); // head tube
    paint.tube(ttFront, stJoin, 0.05, PAINT, 0.042); // top tube
    paint.tube(dtFront, dtBack, 0.066, PAINT, 0.05); // down tube (oversized)
    paint.tube(P.bb, seat(0.45), 0.058); // seat tube
    paint.tube(fork(0.64, 0, 0.01), vec3.add(fork(0.52), [0, -0.02, 0.1]), 0.03, PAINT, 0.06); // head gusset
    paint.ball(dtBack, [0.075, 0.075, 0.075], PAINT);
    paint.ball(stJoin, [0.055, 0.055, 0.055], PAINT);
    paint.axleX(P.bb, 0.085, 0.052, PAINT); // bottom bracket shell
    paint.axleX(P.pivot, 0.1, 0.046, PAINT); // main pivot boss
    // Shock mount bracket on the down tube.
    for (const s of [-1, 1]) {
      paint.tube(vec3.add(P.shockFrame, [0.022 * s, 0, 0]), [0.022 * s, 0.585, -0.2], 0.01, PAINT, 0.05);
    }

    // Hardware
    hw.tube(fork(0.56), fork(0.58), 0.07, DARK); // headset cups
    hw.tube(fork(0.72), fork(0.74), 0.07, DARK);
    hw.tube(seat(0.43), seat(0.46), 0.048, [0.8, 0.1, 0.1]); // seat clamp
    hw.tube(seat(0.4), seat(0.62), 0.031, BLACK); // seatpost
    const saddle = seat(0.64);
    hw.ball(vec3.add(saddle, [0, 0.01, 0.05]), [0.15, 0.05, 0.16], BLACK, [0.08, 0, 0]);
    hw.ball(vec3.add(saddle, [0, 0.005, -0.06]), [0.075, 0.045, 0.2], BLACK, [0.08, 0, 0]);
    hw.axleX(P.shockFrame, 0.06, 0.018, SILVER); // shock bolt
    // Cranks, spindle, pedals
    hw.axleX(P.bb, 0.18, 0.022, SILVER);
    const crankR = vec3.add(P.bb, [0, 0, 0.165]), crankL = vec3.add(P.bb, [0, 0, -0.165]);
    hw.tube(vec3.add(P.bb, [0.08, 0, 0]), vec3.add(crankR, [0.09, 0, 0]), 0.03, BLACK, 0.016);
    hw.tube(vec3.add(P.bb, [-0.08, 0, 0]), vec3.add(crankL, [-0.09, 0, 0]), 0.03, BLACK, 0.016);
    for (const [c, s] of [[crankR, 1], [crankL, -1]]) {
      hw.axleX(vec3.add(c, [0.12 * s, 0.005, 0]), 0.11, 0.014, SILVER);
      hw.box(vec3.add(c, [0.14 * s, 0.01, 0]), [0.1, 0.018, 0.1], DARK);
      for (const [px, pz] of [[-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04], [0.04, 0.04]]) {
        hw.box(vec3.add(c, [0.14 * s + px, 0.022, pz]), [0.006, 0.01, 0.006], SILVER); // pins
      }
    }
    // Chainring + chain guide
    hw.axleX(vec3.add(P.bb, [0.052, 0, 0]), 0.004, 0.17, DARK);
    hw.add(G.torus(0.086, 0.004, 34, 4), at(vec3.add(P.bb, [0.052, 0, 0])), SILVER);
    hw.axleX(vec3.add(P.bb, [0.06, 0, 0]), 0.006, 0.08, BLACK); // spider
    hw.box(vec3.add(P.bb, [0.064, -0.07, 0.05]), [0.006, 0.07, 0.14], BLACK, [-0.5, 0, 0]); // guide plate
    return {
      paint: paint.bake(at(C0)),
      hw: hw.bake(at(C0)),
    };
  }

  // ---------- Swingarm (pivots around P.pivot) ----------
  function buildSwingarm() {
    const paint = builder(), hw = builder();
    const ra = P.rearAxle;
    for (const s of [-1, 1]) {
      paint.tube([0.045 * s, 0.47, 0.15], [0.068 * s, ra[1], ra[2] - 0.02], 0.034, PAINT, 0.026); // chainstay
      paint.tube([0.045 * s, P.stayTop[1], P.stayTop[2]], [0.068 * s, ra[1] + 0.02, ra[2] - 0.01], 0.024); // seatstay
      paint.box([0.074 * s, ra[1], ra[2]], [0.012, 0.07, 0.08], PAINT); // dropout
      paint.tube(vec3.add(P.pivot, [0.04 * s, 0, 0]), vec3.add(P.shockArm, [0.04 * s, 0, 0]), 0.012, PAINT, 0.05); // shock tab
    }
    paint.axleX(P.pivot, 0.14, 0.05, PAINT);
    paint.axleX(vec3.add(vec3.scale(P.stayTop, 0.7), vec3.scale(ra, 0.3)), 0.11, 0.026, PAINT); // stay brace
    paint.axleX(P.stayTop, 0.1, 0.03, PAINT);
    hw.axleX(P.pivot, 0.16, 0.022, SILVER); // pivot bolt
    hw.axleX(P.shockArm, 0.09, 0.018, SILVER); // shock bolt
    hw.axleX(ra, 0.17, 0.02, SILVER); // rear axle
    // Brake caliper (left) and derailleur (right)
    hw.box(vec3.add(ra, [-0.062, 0.075, 0.06]), [0.03, 0.06, 0.08], GOLD, [0.8, 0, 0]);
    hw.box(vec3.add(ra, [0.075, -0.07, 0.03]), [0.02, 0.1, 0.035], DARK, [-0.2, 0, 0]);
    hw.axleX(vec3.add(ra, [0.07, -0.12, 0.035]), 0.012, 0.03, DARK);
    return { paint: paint.bake(at(P.pivot)), hw: hw.bake(at(P.pivot)) };
  }

  // ---------- Fork (steers around the head tube; lowers slide on the stanchions) ----------
  function buildFork() {
    const upper = builder(), lower = builder();
    for (const s of [-1, 1]) {
      upper.tube(fork(0.3, 0.078 * s), fork(0.75, 0.078 * s), 0.038, GOLD); // stanchion
      lower.tube(fork(-0.035, 0.078 * s), fork(0.36, 0.078 * s), 0.054, BLACK); // lower leg
      lower.tube(fork(0.35, 0.078 * s), fork(0.37, 0.078 * s), 0.046, DARK); // wiper seal
      lower.tube(fork(-0.03, 0.078 * s), fork(0.03, 0.078 * s, 0.02), 0.05, BLACK); // axle boss
    }
    // Arch between the lowers (in front of the tire)
    const arch = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      arch.push(fork(0.3 + Math.sin(a) * 0.06, -0.078 * Math.cos(a), 0.035 + Math.sin(a) * 0.012));
    }
    lower.add(G.tube(arch, 0.014, 8), mat4.identity(), BLACK);
    lower.axleX(P.frontAxle, 0.2, 0.02, SILVER); // axle
    lower.box(fork(0.12, -0.075, -0.065), [0.03, 0.08, 0.06], GOLD, [HEAD_ANGLE + 0.3, 0, 0]); // caliper

    // Dual crowns, stem, bars, grips, levers, number plate
    upper.box(fork(0.545, 0, 0.005), [0.24, 0.035, 0.06], BLACK, [HEAD_ANGLE, 0, 0]);
    upper.box(fork(0.735, 0, 0.005), [0.22, 0.028, 0.055], BLACK, [HEAD_ANGLE, 0, 0]);
    upper.tube(fork(0.56), fork(0.76), 0.03, DARK); // steerer
    upper.box(fork(0.765, 0, 0.02), [0.055, 0.035, 0.075], [0.8, 0.1, 0.1], [HEAD_ANGLE, 0, 0]); // stem
    const bc = P.barCenter;
    const bar = [[-0.39, 0.03, 0.022], [-0.3, 0.03, 0.017], [-0.2, 0.025, 0.01], [-0.12, 0.006, 0.002], [-0.06, 0, 0], [0.06, 0, 0],
      [0.12, 0.006, 0.002], [0.2, 0.025, 0.01], [0.3, 0.03, 0.017], [0.39, 0.03, 0.022]].map((p) => vec3.add(bc, p));
    upper.add(G.tube(bar, 0.011, 8), mat4.identity(), DARK);
    upper.axleX(bc, 0.07, 0.034, BLACK); // bar clamp bulge
    for (const s of [-1, 1]) {
      upper.axleX(vec3.add(bc, [0.33 * s, 0.03, 0.02]), 0.13, 0.034, RUBBER); // grip
      upper.axleX(vec3.add(bc, [0.395 * s, 0.03, 0.022]), 0.012, 0.036, [0.8, 0.1, 0.1]); // lock-on collar
      upper.axleX(vec3.add(bc, [0.24 * s, 0.035, 0.01]), 0.03, 0.03, DARK); // brake master cylinder
      upper.tube(vec3.add(bc, [0.25 * s, 0.03, 0.0]), vec3.add(bc, [0.32 * s, 0.02, -0.07]), 0.012, SILVER, 0.008); // lever
    }
    upper.box(vec3.add(bc, [0, 0.08, -0.045]), [0.2, 0.15, 0.006], [0.95, 0.95, 0.95], [-0.2, 0, 0]); // number plate
    upper.box(vec3.add(bc, [0, 0.08, -0.049]), [0.1, 0.07, 0.004], BLACK, [-0.2, 0, 0]); // "number"

    return { upper: upper.bake(steerPivot), lower: lower.bake(steerPivot) };
  }

  // ---------- Wheels (built around the hub, axle along X) ----------
  function buildWheel(rear) {
    const w = builder();
    w.add(G.torus(0.334, 0.03, 48, 10), mat4.identity(), RUBBER); // tire
    const KNOBS = 44;
    for (let i = 0; i < KNOBS; i++) {
      const a = (i / KNOBS) * Math.PI * 2, a2 = a + Math.PI / KNOBS;
      w.box([0, 0.366 * Math.cos(a), 0.366 * Math.sin(a)], [0.02, 0.01, 0.016], RUBBER, [a, 0, 0]);
      for (const s of [-1, 1]) {
        w.box([0.024 * s, 0.357 * Math.cos(a2), 0.357 * Math.sin(a2)], [0.012, 0.01, 0.018], RUBBER, [a2, 0, -0.6 * s]);
      }
    }
    w.add(G.torus(0.3, 0.013, 48, 4), mat4.identity(), BLACK); // rim
    w.add(G.torus(0.31, 0.009, 48, 4), mat4.identity(), DARK);
    // Hub + flanges
    w.axleX([0, 0, 0], 0.12, 0.04, DARK);
    for (const s of [-1, 1]) w.axleX([0.03 * s, 0, 0], 0.005, 0.07, SILVER);
    // 32 spokes, three-cross-ish lacing
    const SPOKES = 32;
    for (let k = 0; k < SPOKES; k++) {
      const s = k % 2 ? 1 : -1;
      const b = (k / SPOKES) * Math.PI * 2;
      const off = ((k >> 1) % 2 ? 1 : -1) * 0.55;
      w.tube([0.03 * s, 0.032 * Math.cos(b), 0.032 * Math.sin(b)], [0.006 * s, 0.292 * Math.cos(b + off), 0.292 * Math.sin(b + off)], 0.0035, SILVER, 0.0035, spokeCyl);
    }
    // Disc rotor (left side)
    w.axleX([-0.052, 0, 0], 0.0025, 0.2, SILVER);
    w.axleX([-0.054, 0, 0], 0.004, 0.09, DARK); // spider
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      w.axleX([-0.056, 0.035 * Math.cos(a), 0.035 * Math.sin(a)], 0.004, 0.01, SILVER); // bolts
    }
    if (rear) {
      for (let i = 0; i < 7; i++) w.axleX([0.032 + i * 0.0045, 0, 0], 0.002, 0.1 - i * 0.008, SILVER); // cassette
    }
    return w.bake();
  }

  // ---------- Rear shock (origin at the frame mount, +Y toward the swingarm mount) ----------
  const SHOCK_REST = vec3.length(vec3.sub(P.shockArm, P.shockFrame));
  const SPRING_START = 0.05, SPRING_END_GAP = 0.025;
  const SPRING_REST = SHOCK_REST - SPRING_START - SPRING_END_GAP;
  function buildShock() {
    const body = builder(), shaft = builder(), spring = builder();
    body.axleX([0, 0, 0], 0.04, 0.03, SILVER); // eyelet
    body.tube([0, 0.01, 0], [0, 0.14, 0], 0.042, DARK); // body
    body.tube([0, 0.035, 0.035], [0, 0.12, 0.035], 0.036, GOLD); // piggyback reservoir
    body.tube([0, 0.045, 0], [0, 0.055, 0], 0.07, [0.8, 0.1, 0.1]); // preload collar
    shaft.axleX([0, 0, 0], 0.04, 0.03, SILVER); // eyelet
    shaft.tube([0, -0.015, 0], [0, -0.03, 0], 0.07, DARK); // spring seat
    shaft.tube([0, 0, 0], [0, -0.16, 0], 0.016, SILVER); // shaft
    const coil = [], TURNS = 6.5, STEPS = 140;
    for (let i = 0; i <= STEPS; i++) {
      const a = (i / STEPS) * TURNS * Math.PI * 2;
      coil.push([Math.cos(a) * 0.029, (i / STEPS) * SPRING_REST, Math.sin(a) * 0.029]);
    }
    spring.add(G.tube(coil, 0.0055, 6), mat4.identity(), SPRING);
    return { body: body.bake(), shaft: shaft.bake(), spring: spring.bake() };
  }

  // ---------- Rider ----------
  function buildRider() {
    const body = builder(), helmet = builder();
    const JERSEY = PAINT, PANTS = [0.34, 0.34, 0.38], SHOE = [0.12, 0.12, 0.13], PAD = [0.2, 0.2, 0.22];
    const hipL = [-0.1, R.hip[1], R.hip[2]], hipR = [0.1, R.hip[1], R.hip[2]];
    body.ball(R.hip, [0.3, 0.2, 0.24], PANTS);
    for (const [hip, knee, foot] of [[hipL, R.kneeL, R.footL], [hipR, R.kneeR, R.footR]]) {
      const ankle = vec3.add(foot, [0, 0.05, 0.03]);
      body.tube(hip, knee, 0.13, PANTS);
      body.ball(knee, [0.12, 0.12, 0.12], PAD);
      body.tube(knee, ankle, 0.1, PANTS);
      body.ball(vec3.add(foot, [0, 0.0, -0.02]), [0.11, 0.08, 0.28], SHOE);
    }
    const chest = vec3.add(vec3.scale(R.hip, 0.3), vec3.scale(R.shoulderMid, 0.7));
    body.tube(vec3.add(R.hip, [0, 0.03, 0]), R.shoulderMid, 0.3, JERSEY, 0.2);
    body.ball(chest, [0.33, 0.28, 0.22], JERSEY, [-0.55, 0, 0]);
    body.ball(vec3.add(R.shoulderMid, [0, -0.02, 0]), [0.4, 0.12, 0.18], JERSEY);
    body.tube(R.shoulderMid, vec3.add(R.head, [0, -0.1, 0.03]), 0.1, [0.8, 0.65, 0.55]); // neck

    // Full-face helmet + goggles
    const H = R.head;
    helmet.ball(H, [0.25, 0.26, 0.29], PAINT, [0.15, 0, 0]); // shell
    helmet.ball(vec3.add(H, [0, -0.085, -0.095]), [0.2, 0.11, 0.17], PAINT); // chin bar
    helmet.ball(vec3.add(H, [0, -0.09, -0.172]), [0.07, 0.04, 0.02], BLACK); // mouth vent
    helmet.ball(vec3.add(H, [0, 0.11, -0.15]), [0.23, 0.02, 0.13], PAINT, [0.35, 0, 0]); // peak
    const band = [];
    for (let i = 0; i <= 12; i++) {
      const a = -1.45 + (i / 12) * 2.9;
      band.push(vec3.add(H, [0.132 * Math.sin(a), 0.02, -0.152 * Math.cos(a)]));
    }
    helmet.add(G.tube(band, 0.018, 6), mat4.identity(), BLACK); // goggle strap/frame
    helmet.ball(vec3.add(H, [0, 0.02, -0.162]), [0.17, 0.05, 0.03], [0.35, 0.3, 0.2]); // lens

    const arms = {};
    for (const s of [-1, 1]) {
      const a = builder(), sh = R.shoulder(s), el = R.elbow(s), hd = R.hand(s);
      a.ball(sh, [0.12, 0.12, 0.12], JERSEY);
      a.tube(sh, el, 0.09, JERSEY);
      a.ball(el, [0.085, 0.085, 0.085], PAD);
      a.tube(el, hd, 0.08, JERSEY);
      a.ball(hd, [0.075, 0.065, 0.1], SHOE); // glove
      arms[s] = a.bake(at(sh));
    }
    return { body: body.bake(at(P.gripCenter)), helmet: helmet.bake(at(P.gripCenter)), armL: arms[-1], armR: arms[1] };
  }

  // ---------- Public: build GPU meshes once, shared by every rider ----------
  DH.buildBikeMeshes = function (renderer) {
    const mk = (geo) => renderer.createMesh(geo);
    const frame = buildFrame(), swing = buildSwingarm(), frk = buildFork(), shock = buildShock(), rider = buildRider();
    return {
      framePaint: mk(frame.paint), frameHW: mk(frame.hw),
      swingPaint: mk(swing.paint), swingHW: mk(swing.hw),
      forkUpper: mk(frk.upper), forkLower: mk(frk.lower),
      wheelFront: mk(buildWheel(false)), wheelRear: mk(buildWheel(true)),
      shockBody: mk(shock.body), shockShaft: mk(shock.shaft), spring: mk(shock.spring),
      chain: mk(G.box()),
      riderBody: mk(rider.body), helmet: mk(rider.helmet), armL: mk(rider.armL), armR: mk(rider.armR),
    };
  };

  DH.BIKE = { WHEEL_R, TRAVEL, SAG, FRONT_OFFSET: -P.frontAxle[2], REAR_OFFSET: P.rearAxle[2] };

  // Rotate (y, z) of a point around the X axis.
  const rotX = (p, a) => {
    const c = Math.cos(a), s = Math.sin(a);
    return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
  };
  const local = (p) => vec3.sub(p, C0);

  /**
   * Builds the entity hierarchy for one bike + rider.
   *   parentBike:  entity the bike hangs from (spins for tailwhips)
   *   parentRider: entity the rider hangs from (does not spin with tailwhips)
   * Returns a rig with update({ front, rear, steer, spin, pose, punch }).
   */
  DH.createBikeRig = function (scene, meshes, parentBike, parentRider, colors) {
    const add = (opts) => scene.add(new Entity(opts));
    const paint = { color: colors.frame, shininess: 70 };
    const hw = { color: [1, 1, 1], shininess: 40 };

    const chassis = add({ parent: parentBike, position: [...C0] });
    add({ parent: chassis, mesh: meshes.framePaint, ...paint });
    add({ parent: chassis, mesh: meshes.frameHW, ...hw });

    const swing = add({ parent: chassis, position: local(P.pivot) });
    add({ parent: swing, mesh: meshes.swingPaint, ...paint });
    add({ parent: swing, mesh: meshes.swingHW, ...hw });
    const rearWheel = add({ parent: swing, mesh: meshes.wheelRear, position: vec3.sub(P.rearAxle, P.pivot), ...hw, shininess: 20 });

    const steer = add({ parent: chassis, position: local(P.headBottom), rotation: [HEAD_ANGLE, 0, 0] });
    const steerYaw = add({ parent: steer });
    add({ parent: steerYaw, mesh: meshes.forkUpper, ...hw, shininess: 60 });
    const lowers = add({ parent: steerYaw });
    add({ parent: lowers, mesh: meshes.forkLower, ...hw, shininess: 50 });
    const frontWheel = add({ parent: lowers, mesh: meshes.wheelFront, position: [0, -0.58, 0], ...hw, shininess: 20 });

    const shock = add({ parent: chassis, position: local(P.shockFrame) });
    add({ parent: shock, mesh: meshes.shockBody, ...hw, shininess: 60 });
    const spring = add({ parent: shock, mesh: meshes.spring, position: [0, SPRING_START, 0], ...hw, shininess: 60 });
    const shaft = add({ parent: shock, mesh: meshes.shockShaft, ...hw, shininess: 80 });

    const chainTop = add({ parent: chassis, mesh: meshes.chain, color: [0.3, 0.3, 0.32], shininess: 30 });
    const chainBottom = add({ parent: chassis, mesh: meshes.chain, color: [0.3, 0.3, 0.32], shininess: 30 });

    // Rider: mirrors the chassis motion (so it bobs with the suspension) but not tailwhips.
    const riderMount = add({ parent: parentRider, position: [...C0] });
    const body = add({ parent: riderMount, position: local(P.gripCenter) });
    add({ parent: body, mesh: meshes.riderBody, color: colors.jersey, shininess: 12 });
    add({ parent: body, mesh: meshes.helmet, color: colors.helmet, shininess: 90 });
    const arms = {};
    for (const s of [-1, 1]) {
      arms[s] = add({ parent: body, position: vec3.sub(R.shoulder(s), P.gripCenter) });
      add({ parent: arms[s], mesh: s < 0 ? meshes.armL : meshes.armR, color: colors.jersey, shininess: 12 });
    }

    const pivotL = local(P.pivot), shockFrameL = local(P.shockFrame);
    const setSegment = (e, a, b, w, d) => {
      e.position = vec3.scale(vec3.add(a, b), 0.5);
      e.rotation = mat4.alignY(vec3.sub(b, a));
      e.scale = [w, vec3.length(vec3.sub(b, a)), d];
    };

    return {
      /**
       * front / rear: suspension compression in meters (0 = fully extended, TRAVEL = bottomed out)
       * steer: handlebar angle (rad), spin: wheel rotation (rad)
       * pose: 0..1 superman, punch: { side, amount }
       */
      update({ front, rear, steer: steerAngle = 0, spin = 0, pose = 0, punch = null }) {
        // Chassis drops/pitches so each axle stays on the ground as its suspension compresses.
        const df = front - SAG, dr = rear - SAG;
        const pitch = (dr - df) / WHEELBASE;
        const dy = -df + P.frontAxle[2] * pitch;
        chassis.position = [0, C0[1] + dy, 0];
        chassis.rotation = [pitch, 0, 0];
        riderMount.position = chassis.position;
        riderMount.rotation = chassis.rotation;

        // Fork: lowers slide up the stanchions.
        lowers.position = [0, Math.min(df, TRAVEL) / Math.cos(HEAD_ANGLE), 0];
        steerYaw.rotation = [0, steerAngle, 0];

        // Swingarm: rotate around the pivot so the rear axle meets the ground.
        const want = rotX([0, -dy, P.rearAxle[2]], -pitch); // rear axle in chassis space
        const v = vec3.sub(want, pivotL), v0 = vec3.sub(local(P.rearAxle), pivotL);
        const theta = Math.atan2(v[2], v[1]) - Math.atan2(v0[2], v0[1]);
        swing.rotation = [theta, 0, 0];

        // Shock follows its swingarm mount.
        const armNow = vec3.add(pivotL, rotX(vec3.sub(local(P.shockArm), pivotL), theta));
        const dir = vec3.sub(armNow, shockFrameL), len = vec3.length(dir);
        shock.rotation = mat4.alignY(dir);
        spring.scale = [1, (len - SPRING_START - SPRING_END_GAP) / SPRING_REST, 1];
        shaft.position = [0, len, 0];

        // Chain runs from the chainring to the (moving) rear cog.
        const axleNow = vec3.add(pivotL, rotX(vec3.sub(local(P.rearAxle), pivotL), theta));
        const bb = local(P.bb), x = 0.052;
        setSegment(chainTop, [x, bb[1] + 0.086, bb[2]], [x, axleNow[1] + 0.045, axleNow[2]], 0.007, 0.012);
        setSegment(chainBottom, [x, bb[1] - 0.086, bb[2]], [x, axleNow[1] - 0.1, axleNow[2] + 0.035], 0.007, 0.012);

        frontWheel.rotation = [spin, 0, 0];
        rearWheel.rotation = [spin, 0, 0];

        body.rotation = [-1.1 * pose, 0, 0];
        for (const s of [-1, 1]) {
          const out = punch && punch.side === s ? punch.amount : 0;
          arms[s].rotation = [-0.5 * out, 0, s * 1.3 * out];
        }
      },
    };
  };
})();
