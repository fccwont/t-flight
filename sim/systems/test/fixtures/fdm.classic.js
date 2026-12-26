// Flight dynamics, X-Plane style: instead of lookup-table stability derivatives, every lifting surface
// (wing panels, stabilizer, fin) computes its own local airflow, angle of attack, lift, drag and pitching
// moment each step, and the forces are summed into a 6-DOF rigid body. Stability, damping, stalls and
// spins all fall out of the geometry.
//
// Frames: world is Y-up, north = -Z, east = +X. Body: nose = -Z, up = +Y, right wing = +X.
// Body rates: w[0] > 0 = pitch up, w[1] > 0 = yaw left, w[2] > 0 = roll left.
(function () {
  const TE = window.TE || (window.TE = {});
  const FS = window.FS || (window.FS = {});
  const { vec3, quat } = TE;
  const DEG = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const approach = (x, target, rate) => x + clamp(target - x, -rate, rate);

  // ISA atmosphere: density (kg/m^3) at altitude h (m).
  FS.airDensity = (h) => 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * h), 4.2559);

  // Lift / drag coefficients for a surface at angle of attack `a` (radians, full -180..180 range).
  function coefficients(s, a, dCL, stallAngle) {
    const slope = (2 * Math.PI * s.AR) / (s.AR + 2);
    const lin = s.cl0 + slope * a + dCL;
    const plate = 1.0 * Math.sin(2 * a); // flat plate, post stall
    const over = a > 0 ? a - stallAngle : -a - (stallAngle - 1 * DEG);
    const stalled = smooth(0, 7 * DEG, over);
    const cl = lin * (1 - stalled) + plate * stalled;
    const cd = s.cd0 + (cl * cl) / (Math.PI * 0.78 * s.AR) + stalled * 1.25 * Math.sin(a) ** 2 + Math.abs(dCL) * 0.04;
    return { cl, cd, stalled };
  }

  // Cessna 172-like trainer.
  FS.C172 = {
    name: 'Cessna 172SP Skyhawk',
    mass: 1043, // kg, 2 people + 3/4 fuel
    inertia: [1825, 2667, 1285], // pitch, yaw, roll (kg m^2)
    maxPower: 134000, // W (180 hp)
    propDiameter: 1.9,
    maxRPM: 2700,
    flapNotches: [0, 10 / 30, 20 / 30, 1], // 0, 10, 20, 30 degrees
    vSpeeds: { vs0: 40, vs: 48, vfe: 85, vno: 129, vne: 163, vr: 55, vy: 74 }, // knots
    surfaces: [
      // pos = aerodynamic center (body m), span axis, area m^2, chord m, AR, cl0, cm0, stall (deg), incidence (deg)
      { name: 'wingLI', pos: [-1.45, 1.05, -0.12], side: -1, area: 4.3, chord: 1.5, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 15, incidence: 1.5, dihedral: 1.7, flap: true },
      { name: 'wingLO', pos: [-4.25, 1.13, -0.12], side: -1, area: 4.0, chord: 1.4, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 16.5, incidence: 0.5, dihedral: 1.7, aileron: 1 },
      { name: 'wingRI', pos: [1.45, 1.05, -0.12], side: 1, area: 4.3, chord: 1.5, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 15, incidence: 1.5, dihedral: 1.7, flap: true },
      { name: 'wingRO', pos: [4.25, 1.13, -0.12], side: 1, area: 4.0, chord: 1.4, AR: 7.4, cl0: 0.25, cm0: -0.06, cd0: 0.009, stall: 16.5, incidence: 0.5, dihedral: 1.7, aileron: -1 },
      { name: 'hstab', pos: [0, 0.3, 4.55], side: 0, area: 3.0, chord: 1.0, AR: 3.8, cl0: 0, cm0: 0, cd0: 0.011, stall: 16, incidence: 1.2, elevator: true, downwash: true, propwash: 0.55 },
      { name: 'vstab', pos: [0, 1.0, 4.75], side: 0, vertical: true, area: 1.6, chord: 1.1, AR: 2.2, cl0: 0, cm0: 0, cd0: 0.011, stall: 18, incidence: 0, rudder: true, propwash: 0.4 },
    ],
    fuselageCdA: [1.6, 2.4, 0.36], // side, vertical, frontal (m^2)
    // Landing gear: body position of the tire bottom when unloaded.
    gear: [
      { name: 'nose', pos: [0, -1.32, -1.55], k: 32000, c: 3200, steer: true, radius: 0.2 },
      { name: 'left', pos: [-1.25, -1.32, 0.42], k: 52000, c: 5200, brake: true, radius: 0.24 },
      { name: 'right', pos: [1.25, -1.32, 0.42], k: 52000, c: 5200, brake: true, radius: 0.24 },
    ],
    // Points that must never touch the ground.
    hardPoints: [
      { pos: [-5.5, 1.1, -0.1], name: 'Left wingtip strike' },
      { pos: [5.5, 1.1, -0.1], name: 'Right wingtip strike' },
      { pos: [0, -0.55, 4.6], name: 'Tail strike', scrape: true },
      { pos: [0, -1.0, -2.05], name: 'Prop strike' },
      { pos: [0, -0.75, 0], name: 'Belly landing' },
      { pos: [0, 1.55, -0.2], name: 'Flipped over' },
      { pos: [0, 1.7, 5.2], name: 'Flipped over' },
    ],
  };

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
      this.reset([0, 0, 0], 0, 0);
    }

    // heading / pitch / flight path angle in degrees (heading 0 = north); speed in m/s.
    reset(pos, heading, speed, onGround = false, pitch = 0, gamma = 0) {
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
      this.gearState = this.spec.gear.map(() => ({ compression: 0, load: 0, contact: false }));
      this.accelBody = [0, 0, 0];
      this.touchdown = null; // { vs (m/s), time } of the last landing
      this.time = 0;
    }

    // env: { groundAt(x, z) -> { height, water, grass }, wind: [x,y,z] m/s }
    step(dt, env) {
      if (this.crashed) return;
      this.time += dt;
      const spec = this.spec, c = this.controls;
      const q = this.q, qi = quat.conjugate(q);
      const rho = FS.airDensity(this.pos[1]);

      // --- Actuators ---
      const pitchCmd = clamp(c.pitch + c.trim, -1, 1);
      this.surf.elevator = approach(this.surf.elevator, pitchCmd, 5 * dt);
      this.surf.aileron = approach(this.surf.aileron, c.roll, 5 * dt);
      this.surf.rudder = approach(this.surf.rudder, c.yaw, 4 * dt);
      this.flap = approach(this.flap, c.flaps, dt / 7);
      this.power = approach(this.power, c.throttle, dt * 1.2);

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

      // --- Propeller: power-limited thrust with a static limit (momentum theory blend) ---
      const P = spec.maxPower * this.power * (rho / 1.225);
      const vAxial = Math.max(0, -vb[2]);
      const thrust = (P * 0.8) / Math.sqrt(vAxial * vAxial + 41 * 41);
      addForce([0, 0, -thrust], [0, 0, -1.8]);
      // Engine torque rolls left, P-factor yaws left at high power / low speed
      M[2] += 0.0004 * P;
      M[1] += thrust * 0.035 * smooth(60, 15, vAxial);
      const diskArea = Math.PI * (spec.propDiameter / 2) ** 2;
      const slipExtra = (2 * thrust) / (rho * diskArea); // extra v^2 in the prop slipstream
      const rpmTarget = Math.min(spec.maxRPM + 100, 650 + 1850 * Math.sqrt(this.power) * (0.86 + vAxial / 400) + vAxial * 4);
      this.rpm = approach(this.rpm, rpmTarget, 900 * dt);
      this.propAngle += (this.rpm / 60) * 2 * Math.PI * dt;
      this.thrust = thrust;

      // --- Lifting surfaces ---
      // Ground effect: within about a wingspan of the ground the wing gains lift and loses induced drag.
      const agl = this.pos[1] - 1.32 - env.groundAt(this.pos[0], this.pos[2]).height;
      const ge = clamp(1 - agl / 9, 0, 1) ** 2;
      let wingCL = 0, wingArea = 0;
      const wb = this.w;
      for (const s of this.surfaces) {
        let v = vec3.add(vb, vec3.cross(wb, s.pos));
        if (s.propwash) {
          const vf = Math.max(0, -v[2]);
          v = [v[0], v[1], v[2] - (Math.sqrt(vf * vf + s.propwash * slipExtra) - vf)];
        }
        v = vec3.sub(v, vec3.scale(s.span, vec3.dot(v, s.span))); // ignore spanwise flow
        const V2 = vec3.dot(v, v);
        if (V2 < 0.25) {
          s.alpha = 0;
          continue;
        }
        let alpha = Math.atan2(-vec3.dot(v, s.normal), vec3.dot(v, s.fwd));
        if (s.downwash && wingArea > 0) alpha -= (2 * (wingCL / wingArea)) / (Math.PI * 7.4) * smooth(0.6, 0.2, Math.abs(alpha));

        let dCL = 0, stallAngle = s.stall * DEG, cm = s.cm0, cd0 = s.cd0;
        if (s.flap) {
          dCL += 1.1 * this.flap;
          stallAngle -= 3 * DEG * this.flap;
          cm -= 0.1 * this.flap;
          cd0 += 0.07 * this.flap;
        }
        if (s.aileron) dCL += 0.42 * this.surf.aileron * s.aileron;
        if (s.elevator) dCL += -0.75 * this.surf.elevator;
        if (s.rudder) dCL += -0.55 * this.surf.rudder;
        const co = coefficients({ ...s, cd0, AR: s.side ? s.AR * (1 + 1.5 * ge) : s.AR }, alpha, dCL, stallAngle);

        const qd = 0.5 * rho * V2 * s.area;
        const vhat = vec3.scale(v, 1 / Math.sqrt(V2));
        const ldir = vec3.normalize(vec3.sub(s.normal, vec3.scale(vhat, vec3.dot(s.normal, vhat))));
        const f = vec3.add(vec3.scale(ldir, co.cl * qd), vec3.scale(vhat, -co.cd * qd));
        addForce(f, s.pos);
        const pm = cm * qd * s.chord * (1 - co.stalled);
        M[0] += s.span[0] * pm; M[1] += s.span[1] * pm; M[2] += s.span[2] * pm;

        s.alpha = alpha;
        s.cl = co.cl;
        s.stalled = co.stalled;
        if (s.side) {
          wingCL += co.cl * s.area;
          wingArea += s.area;
        }
      }
      this.alpha = (this.surfaces[0].alpha + this.surfaces[2].alpha) / 2;

      // --- Fuselage parasite drag (per body axis) ---
      if (tas > 0.1) {
        const cda = spec.fuselageCdA;
        const k = -0.5 * rho * tas;
        addForce([k * vb[0] * cda[0], k * vb[1] * cda[1], k * vb[2] * cda[2]], [0, 0, 0.6]);
      }

      // --- Landing gear ---
      const up = [0, 1, 0];
      const Fw = [0, 0, 0]; // world-frame ground forces (converted below)
      this.onGround = false;
      let maxSink = 0;
      const wWorld = quat.rotate(q, wb);
      const ground = (p) => env.groundAt(p[0], p[2]);
      const nose = quat.rotate(q, [0, 0, -1]);
      spec.gear.forEach((g, i) => {
        const st = this.gearState[i];
        const r = quat.rotate(q, g.pos);
        const p = vec3.add(this.pos, r);
        const gr = ground(p);
        const depth = gr.height - p[1];
        st.contact = depth > 0;
        st.compression = Math.max(0, depth);
        st.load = 0;
        if (depth <= 0) return;
        if (gr.water) return this._crash('Ditched in the water');
        const vp = vec3.add(this.vel, vec3.cross(wWorld, r));
        maxSink = Math.min(maxSink, vp[1]);
        if (depth > 0.5) return this._crash('Landing gear collapsed');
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
        const roll = gr.grass ? 0.06 : 0.018;
        const brake = g.brake ? Math.max(c.brake, c.parkingBrake ? 1 : 0) * 0.7 : 0;
        const fLong = -clamp(vLong / 0.25, -1, 1) * (roll + brake) * Fn;
        const fLat = -clamp(vLat / 0.2, -1, 1) * 0.85 * Fn;
        const fw = [up[0] * Fn + fwd[0] * fLong + side[0] * fLat, Fn + fwd[1] * fLong + side[1] * fLat, up[2] * Fn + fwd[2] * fLong + side[2] * fLat];
        Fw[0] += fw[0]; Fw[1] += fw[1]; Fw[2] += fw[2];
        addForce(quat.rotate(qi, fw), g.pos);
      });
      if (this.crashed) return;
      if (this.onGround && !this._wasOnGround && this.time > 1) this.touchdown = { vs: maxSink, time: this.time };
      if (maxSink < -3.6) return this._crash('Hard landing — gear collapsed');
      this._wasOnGround = this.onGround;

      // Anything other than the wheels touching the ground
      this.scraping = false;
      for (const hp of spec.hardPoints) {
        const r = quat.rotate(q, hp.pos);
        const p = vec3.add(this.pos, r);
        const gr = ground(p);
        if (p[1] < gr.height) {
          const vp = vec3.add(this.vel, vec3.cross(wWorld, r));
          const tooFast = hp.scrape ? vp[1] < -5 : vec3.length(vp) > 4;
          if (gr.water) return this._crash('Ditched in the water');
          if (tooFast) return this._crash(hp.name);
          const d = gr.height - p[1];
          this.scraping = true;
          const fw = vec3.add([0, Math.max(0, 40000 * d - 4000 * vp[1]), 0], vec3.scale([vp[0], 0, vp[2]], -3000));
          addForce(quat.rotate(qi, fw), hp.pos);
        }
      }

      // --- Integrate ---
      const m = spec.mass;
      const Fworld = quat.rotate(q, F);
      this.accelBody = vec3.scale(F, 1 / m); // specific force felt by the pilot (no gravity)
      this.vel[0] += (Fworld[0] / m) * dt;
      this.vel[1] += (Fworld[1] / m - 9.81) * dt;
      this.vel[2] += (Fworld[2] / m) * dt;
      for (let k = 0; k < 3; k++) this.pos[k] += this.vel[k] * dt;

      const I = spec.inertia;
      const Iw = [I[0] * wb[0], I[1] * wb[1], I[2] * wb[2]];
      const gyro = vec3.cross(wb, Iw);
      for (let k = 0; k < 3; k++) wb[k] += ((M[k] - gyro[k]) / I[k]) * dt;
      this.q = quat.integrateBody(q, wb, dt);
    }

    _crash(reason) {
      this.crashed = reason;
      this.vel = [0, 0, 0];
      this.w = [0, 0, 0];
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
        stallWarning: this.surfaces.some((s) => s.side && s.alpha > (s.stall - 4.5 - (s.flap ? 3 * this.flap : 0)) * DEG && ias > 3),
        rpm: this.rpm,
        gload: this.accelBody[1] / 9.81,
      };
    }
  }

  FS.FlightModel = FlightModel;
})();
