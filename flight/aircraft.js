// Procedural Cessna 172-style model: lofted fuselage, high wing with struts, moving control surfaces.
// Body frame matches the flight model: nose = -Z, up = +Y, right wing = +X, origin = center of gravity.
(function () {
  const FS = window.FS;
  const { geometry, mat4, vec3 } = TE;
  const DEG = Math.PI / 180;

  // Fuselage cross-sections: z, center y, width, height.
  const STATIONS = [
    [-2.32, -0.1, 0.02, 0.02], [-2.27, -0.1, 0.2, 0.2], [-2.14, -0.1, 0.4, 0.4],
    [-2.08, -0.12, 0.82, 0.76], [-1.6, -0.06, 1.02, 0.92], [-1.3, 0.0, 1.05, 0.95],
    [-1.05, 0.05, 1.1, 1.05], [-0.35, 0.25, 1.15, 1.45], [0.6, 0.25, 1.12, 1.42],
    [1.4, 0.32, 0.88, 1.05], [2.6, 0.42, 0.6, 0.72], [3.8, 0.52, 0.4, 0.5],
    [4.9, 0.6, 0.24, 0.34], [5.35, 0.62, 0.1, 0.16], [5.45, 0.62, 0.01, 0.01],
  ];

  // Sweep superellipse cross-sections along Z into a smooth hull.
  function loft(stations, sides, colorFn) {
    const pos = [], col = [], normals = [], indices = [];
    const P = (s, k) => {
      const [z, yc, w, h] = stations[s];
      const a = (k / sides) * Math.PI * 2, sx = Math.sin(a), cy = Math.cos(a), e = 2 / 2.6;
      return [Math.sign(sx) * Math.abs(sx) ** e * w / 2, yc + Math.sign(cy) * Math.abs(cy) ** e * h / 2, z];
    };
    const S = stations.length;
    for (let s = 0; s < S; s++) {
      for (let k = 0; k <= sides; k++) {
        const p = P(s, k);
        pos.push(...p);
        const ts = vec3.sub(P(Math.min(s + 1, S - 1), k), P(Math.max(s - 1, 0), k));
        const tk = vec3.sub(P(s, k + 1), P(s, k - 1));
        let n = vec3.normalize(vec3.cross(ts, tk));
        if (s === 0) n = [0, 0, -1];
        if (s === S - 1) n = [0, 0, 1];
        normals.push(...n);
        col.push(...colorFn(p, k / sides));
      }
    }
    const R = sides + 1;
    for (let s = 0; s < S - 1; s++) {
      for (let k = 0; k < sides; k++) {
        const a = s * R + k, b = a + 1, c = a + R, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    return { positions: pos, normals, colors: col, indices };
  }

  // Flat-shaded extruded convex polygon. pts: [[z, y], ...] in order; t = half thickness along X.
  function prism(pts, t) {
    const positions = [], normals = [], indices = [];
    const cz = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const center = [0, cy, cz];
    // Emit a flat polygon facing away from the prism center.
    const face = (verts) => {
      let n = vec3.normalize(vec3.cross(vec3.sub(verts[1], verts[0]), vec3.sub(verts[2], verts[0])));
      const mid = vec3.scale(verts.reduce((a, v) => vec3.add(a, v), [0, 0, 0]), 1 / verts.length);
      if (vec3.dot(n, vec3.sub(mid, center)) < 0) {
        verts = [...verts].reverse();
        n = vec3.scale(n, -1);
      }
      const base = positions.length / 3;
      for (const v of verts) { positions.push(...v); normals.push(...n); }
      for (let i = 1; i < verts.length - 1; i++) indices.push(base, base + i, base + i + 1);
    };
    const v = (p, x) => [x, p[1], p[0]];
    face(pts.map((p) => v(p, t)));
    face(pts.map((p) => v(p, -t)));
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
      face([v(p0, t), v(p1, t), v(p1, -t), v(p0, -t)]);
    }
    return { positions, normals, indices };
  }

  const box = geometry.box();
  const cyl = geometry.cylinder(0.5, 1, 14);
  const sphere = geometry.sphere(0.5, 8, 12);
  const T = (p, r = [0, 0, 0], s = [1, 1, 1]) => mat4.fromTRS(p, r, s);

  // Returns geometries for each moving part (in their own hinge frames) plus the static body.
  FS.aircraftGeometry = function (livery = {}) {
    const white = livery.body || [0.95, 0.95, 0.93];
    const stripe = livery.stripe || [0.12, 0.27, 0.62];
    const accent = livery.accent || [0.78, 0.1, 0.1];
    const glass = [0.08, 0.12, 0.18];
    const dark = [0.15, 0.15, 0.16];
    const metal = [0.55, 0.56, 0.58];

    const hull = loft(STATIONS, 24, (p, f) => {
      if (p[2] < -2.1) return accent; // spinner
      const side = Math.abs(Math.cos(f * Math.PI * 2));
      if (p[2] > -1.9 && side < 0.2 && side > 0.02) return stripe;
      if (p[2] > -1.9 && side < 0.28) return accent;
      return white;
    });

    const parts = [{ geo: hull }];
    const add = (geo, matrix, color) => parts.push({ geo, matrix, color });

    // Windows (separate mesh: hidden from the cockpit camera)
    const glassParts = [];
    const pane = (m) => glassParts.push({ geo: box, matrix: m, color: glass });
    for (const sx of [-1, 1]) {
      pane(T([sx * 0.565, 0.66, -0.25], [0, 0, 0], [0.03, 0.4, 1.25]));
      pane(T([sx * 0.52, 0.64, 0.75], [0, 0, 0], [0.03, 0.32, 0.55]));
    }
    pane(T([0, 0.79, -0.7], [-29.7 * DEG, 0, 0], [0.98, 0.03, 0.8]));
    pane(T([0, 0.86, 1.05], [12 * DEG, 0, 0], [0.62, 0.03, 0.7]));

    // Cockpit frame, only visible from inside: roof, pillars, sills, glare shield
    const trim = [0.3, 0.3, 0.29], frame = [0.12, 0.12, 0.13];
    const tube = (a, b, r = 0.035) => ({ geo: geometry.tube([a, b], r, 6), color: frame });
    const cockpitParts = [
      { geo: box, matrix: T([0, 0.985, 0.1], [0, 0, 0], [1.15, 0.03, 1.6]), color: trim },
      { geo: box, matrix: T([0, 0.36, -0.95], [0, 0, 0], [1.1, 0.12, 0.5]), color: [0.08, 0.08, 0.09] },
      tube([0, 0.58, -1.03], [0, 0.97, -0.36], 0.012),
    ];
    for (const sx of [-1, 1]) {
      cockpitParts.push(
        tube([sx * 0.5, 0.42, -1.05], [sx * 0.55, 0.975, -0.35], 0.045),
        tube([sx * 0.56, 0.35, 0.55], [sx * 0.56, 0.975, 0.55], 0.05),
        tube([sx * 0.57, 0.975, -0.35], [sx * 0.57, 0.975, 0.55]),
        tube([sx * 0.57, 0.44, -0.95], [sx * 0.57, 0.44, 0.55], 0.03),
      );
    }

    // Wings (fixed parts; flaps and ailerons are separate)
    for (const sx of [-1, 1]) {
      const d = sx * 1.7 * DEG;
      add(box, T([sx * 1.7, 1.08, 0.08], [0, 0, d], [2.5, 0.16, 1.15]), white);
      add(box, T([sx * 4.2, 1.15, 0.08], [0, 0, d], [2.6, 0.14, 1.1]), white);
      add(box, T([sx * 4.2, 1.15, 0.78], [0, 0, d], [2.6, 0.06, 0.3]), white); // under-aileron fill
      add(box, T([sx * 5.55, 1.2, 0.2], [0, 0, d], [0.12, 0.12, 1.3]), white);
      add(box, T([sx * 5.62, 1.2, -0.25], [0, 0, 0], [0.06, 0.08, 0.12]), sx < 0 ? [1, 0.1, 0.1] : [0.1, 1, 0.2]);
      add(box, T([sx * 0.6, 0.98, 0.08], [0, 0, 0], [0.2, 0.08, 1.2]), white); // wing root fairing
      // Strut
      add(geometry.tube([[sx * 0.55, -0.32, 0.12], [sx * 2.75, 1.0, 0.05]], 0.04, 6), null, white);
      // Main gear leg, wheel, fairing
      add(geometry.tube([[sx * 0.45, -0.5, 0.42], [sx * 1.18, -1.08, 0.42]], 0.035, 6), null, metal);
      add(cyl, T([sx * 1.25, -1.08, 0.42], [0, 0, Math.PI / 2], [0.48, 0.15, 0.48]), dark);
      add(sphere, T([sx * 1.27, -1.02, 0.4], [0, 0, 0], [0.22, 0.32, 0.75]), white);
    }
    // Nose gear
    add(geometry.tube([[0, -0.5, -1.55], [0, -1.12, -1.55]], 0.035, 6), null, metal);
    add(cyl, T([0, -1.12, -1.55], [0, 0, Math.PI / 2], [0.4, 0.12, 0.4]), dark);
    add(sphere, T([0, -1.05, -1.58], [0, 0, 0], [0.18, 0.28, 0.62]), white);

    // Tail: horizontal stabilizer, fin with dorsal
    add(box, T([0, 0.56, 4.65], [0, 0, 0], [3.4, 0.07, 0.7]), white);
    add(prism([[3.9, 0.55], [5.2, 0.55], [5.2, 1.95], [4.85, 1.95]], 0.04), null, white);
    add(prism([[2.9, 0.75], [3.95, 0.55], [4.1, 0.95]], 0.035), null, white);
    add(box, T([0, 1.97, 5.0], [0, 0, 0], [0.08, 0.07, 0.15]), [1, 0.1, 0.1]); // beacon
    // Exhaust / cowl details
    add(box, T([0.3, -0.55, -1.5], [0, 0, 0], [0.08, 0.08, 0.3]), dark);
    add(box, T([0, -0.18, -2.09], [0, 0, 0], [0.5, 0.18, 0.02]), dark); // cowl inlet

    const surface = (len, chord, thick, color) => geometry.merge([{ geo: box, matrix: T([0, 0, chord / 2], [0, 0, 0], [len, thick, chord]), color }]);
    return {
      body: geometry.merge(parts),
      glass: geometry.merge(glassParts),
      cockpit: geometry.merge(cockpitParts),
      flap: surface(2.3, 0.35, 0.07, white),
      aileron: surface(2.2, 0.3, 0.06, white),
      elevator: surface(3.3, 0.35, 0.05, white),
      rudder: geometry.merge([{ geo: prism([[0, 0.5], [0.38, 0.6], [0.32, 2.0], [0, 1.95]], 0.035), color: accent }]),
      prop: geometry.merge([
        { geo: box, matrix: T([0, 0, 0], [0, 0, 0], [0.13, 1.9, 0.035]), color: dark },
        { geo: box, matrix: T([0, 0.9, 0.005], [0, 0, 0], [0.135, 0.1, 0.035]), color: [0.95, 0.8, 0.1] },
        { geo: box, matrix: T([0, -0.9, 0.005], [0, 0, 0], [0.135, 0.1, 0.035]), color: [0.95, 0.8, 0.1] },
      ]),
    };
  };

  // Hinge positions for the moving parts.
  const HINGES = {
    flapL: [-1.7, 1.06, 0.655], flapR: [1.7, 1.06, 0.655],
    aileronL: [-4.2, 1.14, 0.63], aileronR: [4.2, 1.14, 0.63],
    elevator: [0, 0.56, 5.0], rudder: [0, 0, 5.2], prop: [0, -0.1, -2.2],
  };

  // Single static mesh of the whole airplane (for parked aircraft).
  FS.aircraftStaticGeometry = function (livery) {
    const g = FS.aircraftGeometry(livery);
    const at = (p) => mat4.fromTRS(p, [0, 0, 0], [1, 1, 1]);
    return geometry.merge([
      { geo: g.body },
      { geo: g.glass },
      { geo: g.flap, matrix: at(HINGES.flapL) }, { geo: g.flap, matrix: at(HINGES.flapR) },
      { geo: g.aileron, matrix: at(HINGES.aileronL) }, { geo: g.aileron, matrix: at(HINGES.aileronR) },
      { geo: g.elevator, matrix: at(HINGES.elevator) }, { geo: g.rudder, matrix: at(HINGES.rudder) },
      { geo: g.prop, matrix: mat4.fromTRS(HINGES.prop, [0, 0, 0.6], [1, 1, 1]) },
    ]);
  };

  // Player aircraft: root entity driven by the flight model's position & quaternion, with animated parts.
  class AircraftVisual {
    constructor(engine, livery) {
      const r = engine.renderer, g = FS.aircraftGeometry(livery);
      this.root = engine.scene.add(new TE.Entity({ name: 'aircraft', quaternion: [0, 0, 0, 1] }));
      const part = (geo, hinge) => engine.scene.add(new TE.Entity({ mesh: r.createMesh(geo), position: hinge || [0, 0, 0], parent: this.root, shininess: 60 }));
      this.body = part(g.body);
      this.glass = part(g.glass);
      this.cockpit = part(g.cockpit);
      this.cockpit.visible = false;
      const flapMesh = r.createMesh(g.flap), ailMesh = r.createMesh(g.aileron);
      const child = (mesh, hinge) => engine.scene.add(new TE.Entity({ mesh, position: hinge, parent: this.root, shininess: 60 }));
      this.flapL = child(flapMesh, HINGES.flapL);
      this.flapR = child(flapMesh, HINGES.flapR);
      this.aileronL = child(ailMesh, HINGES.aileronL);
      this.aileronR = child(ailMesh, HINGES.aileronR);
      this.elevator = part(g.elevator, HINGES.elevator);
      this.rudder = part(g.rudder, HINGES.rudder);
      this.prop = part(g.prop, HINGES.prop);
    }

    // Inside view: hide window panes (they would block the view) and the prop, show the cabin frame.
    setInterior(inside) {
      this.glass.visible = !inside;
      this.cockpit.visible = inside;
      this.prop.visible = !inside;
    }

    update(fm) {
      this.root.position = [...fm.pos];
      this.root.quaternion = [...fm.q];
      const s = fm.surf;
      this.flapL.rotation[0] = this.flapR.rotation[0] = fm.flap * 30 * DEG;
      this.aileronL.rotation[0] = s.aileron * 20 * DEG;
      this.aileronR.rotation[0] = -s.aileron * 20 * DEG;
      this.elevator.rotation[0] = -s.elevator * 25 * DEG;
      this.rudder.rotation[1] = s.rudder * 20 * DEG;
      this.prop.rotation[2] = fm.rpm > 1400 ? fm.propAngle * 0.13 : fm.propAngle; // fake strobe slow-down at speed
    }
  }

  FS.AircraftVisual = AircraftVisual;
})();
