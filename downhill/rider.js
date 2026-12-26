// A downhill rider: bike + body model, arcade bike physics, air tricks, crashes and punches.
// Controls object: { steer, pedal, brake, boost, jump, flip, tailwhip, superman, punch }
(function () {
  const DH = window.DH;
  const { Entity } = TE;

  const G = 14; // gravity (a bit stronger than real for a snappier feel)
  const TAU = Math.PI * 2;
  const MAX_SPEED = 42;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const wrap = (a) => a - TAU * Math.round(a / TAU);
  DH.wrapAngle = wrap;

  class Rider {
    constructor(engine, track, meshes, { name, color, isPlayer = false }) {
      Object.assign(this, { engine, track, meshes, name, color, isPlayer });
      this.onEvent = null; // (text, kind) => void, used for the player's HUD
      this._build();
    }

    // ---------- Model ----------
    _build() {
      const scene = this.engine.scene;
      const group = (parent, position = [0, 0, 0]) => scene.add(new Entity({ parent, position }));
      this.root = group(null); // ground contact point, yaw only
      this.tilt = group(this.root, [0, 0.7, 0]); // pitch / roll / flips pivot around the bike's middle
      this.bikeGroup = group(this.tilt, [0, -0.7, 0]); // spins for tailwhips
      this.riderGroup = group(this.tilt, [0, -0.7, 0]); // rider stays put during tailwhips
      const c = this.color;
      this.rig = DH.createBikeRig(scene, this.meshes, this.bikeGroup, this.riderGroup, {
        frame: c,
        jersey: c,
        helmet: c.map((v) => 0.45 + v * 0.55),
      });
      this.susp = {
        front: { x: DH.BIKE.SAG, v: 0, g: null, gv: 0, offset: DH.BIKE.FRONT_OFFSET },
        rear: { x: DH.BIKE.SAG, v: 0, g: null, gv: 0, offset: -DH.BIKE.REAR_OFFSET },
      };
      this.wheelSpin = 0;
      this.steerVis = 0;
      this.prevSpeed = 0;
    }

    // Spring-damper per wheel. x = compression (m). Terrain bumps push the wheel up into the travel,
    // braking dives the fork, landings slam it, and in the air it extends fully.
    _suspension(dt) {
      if (dt <= 0) return;
      const { TRAVEL } = DH.BIKE;
      const K = 230, D = 17;
      const [fx, fz] = this.forward;
      const accel = clamp((this.currentSpeed - this.prevSpeed) / Math.max(dt, 1e-4), -40, 40);
      this.prevSpeed = this.currentSpeed;
      for (const w of [this.susp.front, this.susp.rear]) {
        const g = this.track.heightAt(this.pos[0] + fx * w.offset, this.pos[2] + fz * w.offset);
        let a;
        if (this.onGround && !this.crashed && w.g !== null) {
          const gv = (g - w.g) / dt;
          const ga = clamp((gv - w.gv) / dt, -150, 150) * 0.5;
          w.gv = gv;
          const pitchLoad = (w.offset > 0 ? -1 : 1) * accel * 0.35; // braking loads the front
          a = G + ga - K * w.x - D * w.v + pitchLoad;
        } else {
          w.gv = 0;
          a = -K * w.x - D * w.v; // unloaded: spring pushes to full extension
        }
        w.g = g;
        w.v += a * dt;
        w.x += w.v * dt;
        if (w.x < 0) (w.x = 0), (w.v = Math.max(w.v, 0));
        if (w.x > TRAVEL) (w.x = TRAVEL), (w.v = Math.min(w.v, 0));
      }
    }

    // ---------- State ----------
    placeAt(s, lateral) {
      const [x, z] = this.track.pointAt(s, lateral);
      const [dx, dz] = this.track.dirAt(s);
      this.pos = [x, this.track.heightAt(x, z), z];
      this.yaw = Math.atan2(-dx, -dz);
      this.speed = 0;
      this.vy = 0;
      this.vel = [0, 0, 0];
      this.onGround = true;
      this.pitch = 0;
      this.roll = 0;
      this.crashed = false;
      this.crashT = 0;
      this.wobble = 0;
      this.punchT = 0;
      this.punchSide = 1;
      this._resetAir();
      const loc = this.track.locate(x, z);
      this.s = loc.s;
      this.lateral = loc.lateral;
    }

    resetRace(s, lateral) {
      this.placeAt(s, lateral);
      this.boost = 30;
      this.score = 0;
      this.finished = false;
      this.finishTime = 0;
    }

    _resetAir() {
      this.airTime = 0;
      this.flip = 0;
      this.whip = 0;
      this.whipHeld = false;
      this.pose = 0;
      this.spin = 0;
      this.supermanTime = 0;
    }

    get forward() {
      return [-Math.sin(this.yaw), -Math.cos(this.yaw)];
    }

    // Heading used by the camera: direction of travel while airborne, bike heading otherwise.
    get travelYaw() {
      if (!this.onGround && Math.hypot(this.vel[0], this.vel[2]) > 1) return Math.atan2(-this.vel[0], -this.vel[2]);
      return this.yaw;
    }

    get currentSpeed() {
      return this.onGround ? this.speed : Math.hypot(this.vel[0], this.vel[2]);
    }

    _event(text, kind) {
      if (this.onEvent) this.onEvent(text, kind);
    }

    // Returns -1 / +1 if `other` is beside us within punching range (left / right), else 0.
    sideOf(other) {
      if (other === this || other.crashed || !other.onGround || !this.onGround) return 0;
      const [fx, fz] = this.forward;
      const dx = other.pos[0] - this.pos[0], dz = other.pos[2] - this.pos[2];
      const along = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
      return Math.abs(along) < 1.8 && Math.abs(lat) < 2.4 && Math.abs(lat) > 0.3 ? Math.sign(lat) : 0;
    }

    getHit(attacker) {
      if (this.crashed) return;
      if (this.isPlayer) {
        this.speed *= 0.65;
        this.wobble = 0.7;
        this._event(`Hit by ${attacker.name}!`, 'bad');
      } else {
        this.crash();
      }
    }

    crash(reason) {
      if (this.crashed) return;
      this.crashed = true;
      this.crashT = 0;
      const sp = this.currentSpeed * 0.5;
      const [fx, fz] = this.onGround ? this.forward : [this.vel[0], this.vel[2]].map((v) => v / Math.max(1, Math.hypot(this.vel[0], this.vel[2])));
      this.crashVel = [fx * sp, fz * sp];
      this.crashRoll = (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random() * 0.3);
      this.crashSpin = (Math.random() - 0.5) * 12;
      if (reason) this._event(reason, 'bad');
    }

    // ---------- Simulation ----------
    update(dt, c) {
      const t = this.track;
      this.punchT = Math.max(0, this.punchT - dt);
      this.lastSteer = c.steer || 0;

      if (this.crashed) {
        this.crashT += dt;
        this.pos[0] += this.crashVel[0] * dt;
        this.pos[2] += this.crashVel[1] * dt;
        const k = Math.exp(-2.5 * dt);
        this.crashVel[0] *= k;
        this.crashVel[1] *= k;
        this.pos[1] = t.heightAt(this.pos[0], this.pos[2]);
        this.crashSpin *= k;
        this.pitch += this.crashSpin * dt;
        this.roll += (this.crashRoll - this.roll) * Math.min(1, dt * 6);
        if (this.crashT > 2.2) {
          const loc = t.locate(this.pos[0], this.pos[2]);
          this.placeAt(loc.s, clamp(loc.lateral, -3, 3));
          this.speed = 8;
        }
        this._updateVisual(dt);
        return;
      }

      if (this.onGround) this._ground(dt, c);
      else this._air(dt, c);

      // Trees, rocks and gate posts.
      for (const o of t.obstaclesNear(this.pos[0], this.pos[2])) {
        const dx = this.pos[0] - o.x, dz = this.pos[2] - o.z, d = Math.hypot(dx, dz), min = o.r + 0.4;
        if (d >= min || this.pos[1] > o.top) continue;
        if (this.currentSpeed > 9) {
          this.crash(this.isPlayer ? 'WIPEOUT!' : null);
          break;
        }
        this.pos[0] = o.x + (dx / (d || 1)) * min;
        this.pos[2] = o.z + (dz / (d || 1)) * min;
        this.speed *= 0.5;
      }

      const loc = t.locate(this.pos[0], this.pos[2]);
      this.s = loc.s;
      this.lateral = loc.lateral;
      this.offTrack = loc.dist > t.halfWidth;
      if (loc.dist > 45) this.crash(this.isPlayer ? 'Out of bounds!' : null);

      if (c.punch && this.punchT <= 0 && this.onGround) {
        this.punchT = 0.35;
        this.punchSide = c.punch;
        this.justPunched = true; // the race manager resolves who got hit
      }
      this._updateVisual(dt);
    }

    _ground(dt, c) {
      const t = this.track;
      let [fx, fz] = this.forward;
      const [x, z] = [this.pos[0], this.pos[2]];
      const slope = (t.heightAt(x + fx, z + fz) - t.heightAt(x - fx, z - fz)) / 2; // rise per meter ahead

      let a = (-G * slope) / Math.hypot(1, slope);
      a += c.pedal * 7 * Math.max(0, 1 - this.speed / 20);
      this.boosting = c.boost && this.boost > 0;
      if (this.boosting) {
        a += 11;
        this.boost = Math.max(0, this.boost - 28 * dt);
      }
      a -= c.brake * 14;
      a -= 0.0035 * this.speed * this.speed;
      if (this.offTrack) a -= 1.5 + 0.02 * this.speed * this.speed; // grass and rocks slow you down
      this.speed = clamp(this.speed + a * dt, 0, MAX_SPEED);

      let steer = c.steer;
      if (this.wobble > 0) {
        this.wobble -= dt;
        steer += Math.sin(this.wobble * 30) * 0.6;
      }
      const turnRate = (2.4 / (1 + this.speed * 0.04)) * Math.min(1, this.speed / 3);
      this.yaw -= steer * turnRate * dt;
      [fx, fz] = this.forward;

      const nx = x + fx * this.speed * dt, nz = z + fz * this.speed * dt;
      const newH = t.heightAt(nx, nz);
      if (c.jump) this.vy = Math.max(this.vy, 0) + 4.5;
      const ballisticY = this.pos[1] + this.vy * dt - 0.5 * G * dt * dt;

      if (ballisticY > newH + 0.03 && (this.speed > 5 || c.jump)) {
        // The ground fell away faster than gravity pulls us: we're airborne.
        this.onGround = false;
        this.vel = [fx * this.speed, this.vy - G * dt, fz * this.speed];
        this.pos = [nx, ballisticY, nz];
        this.takeoffPitch = this.pitch;
        this._resetAir();
        return;
      }
      this.vy = (newH - this.pos[1]) / dt;
      this.pos = [nx, newH, nz];

      this.pitch += (Math.atan(slope) - this.pitch) * Math.min(1, dt * 12);
      const lean = -steer * 0.45 * Math.min(1, this.speed / 12);
      this.roll += (lean - this.roll) * Math.min(1, dt * 8);
      this.pose = Math.max(0, this.pose - dt * 5);
    }

    _air(dt, c) {
      const t = this.track;
      this.airTime += dt;
      this.vel[1] -= G * dt;
      for (let k = 0; k < 3; k++) this.pos[k] += this.vel[k] * dt;

      // Spins (steer), flips (flip), tailwhips and superman.
      const spinRate = c.steer * 7;
      this.yaw -= spinRate * dt;
      this.spin += Math.abs(spinRate * dt);
      this.flip += c.flip * 6.5 * dt;
      if (c.tailwhip || Math.abs(wrap(this.whip)) > 1e-6) {
        // Once started, a tailwhip keeps going until the bike comes all the way around.
        const before = this.whip;
        this.whip += 13 * dt;
        const passed = Math.floor(this.whip / TAU) > Math.floor(before / TAU);
        if (passed && !c.tailwhip) this.whip = Math.round(this.whip / TAU) * TAU;
      }
      this.pose = clamp(this.pose + (c.superman ? 5 : -5) * dt, 0, 1);
      if (this.pose > 0.8) this.supermanTime += dt;

      // Nose follows the trajectory a little.
      const horiz = Math.hypot(this.vel[0], this.vel[2]);
      const trajPitch = Math.atan2(this.vel[1], Math.max(horiz, 1)) * 0.6;
      this.pitch += (trajPitch - this.pitch) * Math.min(1, dt * 2);
      this.roll += (0 - this.roll) * Math.min(1, dt * 4);

      const ground = t.heightAt(this.pos[0], this.pos[2]);
      if (this.pos[1] <= ground) {
        this.pos[1] = ground;
        this._land(horiz);
      }
    }

    _land(horiz) {
      const t = this.track;
      const velYaw = Math.atan2(-this.vel[0], -this.vel[2]);
      const yawOff = wrap(this.yaw - velYaw);
      const flipOff = wrap(this.flip);
      const whipOff = wrap(this.whip);
      const hardness = -this.vel[1];
      this.onGround = true;
      // Landing slams the suspension.
      for (const w of [this.susp.front, this.susp.rear]) w.v = Math.max(w.v, hardness * 0.9);

      const bad =
        Math.abs(yawOff) > 0.8 || Math.abs(flipOff) > 0.8 || Math.abs(whipOff) > 0.6 || this.pose > 0.35 || hardness > 28;
      if (bad) {
        this.crash(this.isPlayer ? 'BAILED!' : null);
        return;
      }

      this.speed = Math.min(MAX_SPEED, horiz * Math.cos(yawOff));
      const [fx, fz] = this.forward;
      const x = this.pos[0], z = this.pos[2];
      this.vy = ((t.heightAt(x + fx, z + fz) - t.heightAt(x - fx, z - fz)) / 2) * this.speed;

      // Score the tricks.
      const names = [];
      let points = 0;
      const spins = Math.round(this.spin / TAU);
      if (spins > 0) {
        names.push(`${spins * 360}`);
        points += spins * 250;
      }
      const flips = Math.round(Math.abs(this.flip) / TAU);
      if (flips > 0) {
        names.push((flips > 1 ? `${flips}x ` : '') + (this.flip > 0 ? 'Backflip' : 'Frontflip'));
        points += flips * 400;
      }
      const whips = Math.round(this.whip / TAU);
      if (whips > 0) {
        names.push((whips > 1 ? `${whips}x ` : '') + 'Tailwhip');
        points += whips * 300;
      }
      if (this.supermanTime > 0.15) {
        names.push('Superman');
        points += Math.round(150 + this.supermanTime * 400);
      }
      if (this.airTime > 1.2) {
        names.push('Big Air');
        points += Math.round(this.airTime * 60);
      }
      if (points > 0) {
        this.score += points;
        this.boost = Math.min(100, this.boost + points / 12);
        this._event(`${names.join(' + ')}  +${points}`, 'good');
      }
      this.flip = 0;
      this.whip = 0;
      this.pitch = 0;
    }

    _updateVisual(dt) {
      this._suspension(dt);
      const speed = this.crashed ? 0 : this.currentSpeed;
      this.wheelSpin -= (speed / DH.BIKE.WHEEL_R) * dt;
      const steerTarget = this.onGround && !this.crashed ? -(this.lastSteer || 0) * 0.35 / (1 + speed * 0.06) : 0;
      this.steerVis += (steerTarget - this.steerVis) * Math.min(1, dt * 10);

      this.root.position = [...this.pos];
      this.root.rotation = [0, this.yaw, 0];
      this.tilt.rotation = [this.pitch + this.flip, 0, this.roll];
      this.bikeGroup.rotation = [0, this.whip, 0];
      const punchAmount = this.punchT > 0 ? Math.sin((this.punchT / 0.35) * Math.PI) : 0;
      this.rig.update({
        front: this.susp.front.x,
        rear: this.susp.rear.x,
        steer: this.steerVis,
        spin: this.wheelSpin,
        pose: this.pose,
        punch: { side: this.punchSide, amount: punchAmount },
      });
    }
  }

  DH.Rider = Rider;
})();
