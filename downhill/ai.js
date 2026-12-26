// AI opponent: follows a racing lane down the track, brakes for tight bends, rubber-bands to the
// player, throws the occasional trick, and picks fights when riding alongside you.
(function () {
  const DH = window.DH;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  class AIController {
    constructor(rider, track, skill) {
      this.rider = rider;
      this.track = track;
      this.skill = skill; // ~0.8 (slow) .. 1.0 (fast)
      this.lane = 0;
      this.laneTimer = 0;
      this.trick = null;
      this.punchCooldown = 4 + Math.random() * 4;
      this.aggression = 0.3 + Math.random() * 0.5;
    }

    controls(dt, player) {
      const r = this.rider, t = this.track;
      const c = { steer: 0, pedal: 0, brake: 0, boost: false, jump: false, flip: 0, tailwhip: false, superman: false, punch: 0 };
      if (r.crashed) return c;

      if (r.finished) {
        c.brake = 0.5;
        return c;
      }

      this.laneTimer -= dt;
      if (this.laneTimer <= 0) {
        this.lane = (Math.random() * 2 - 1) * 3.5;
        this.laneTimer = 2 + Math.random() * 4;
      }

      if (r.onGround) {
        this.trick = null;
        // Steer toward a point further down the track.
        const [tx, tz] = t.pointAt(r.s + 8 + r.speed * 0.5, this.lane);
        const want = Math.atan2(-(tx - r.pos[0]), -(tz - r.pos[2]));
        c.steer = clamp(-DH.wrapAngle(want - r.yaw) * 3, -1, 1);

        const [ax, az] = t.dirAt(r.s), [bx, bz] = t.dirAt(r.s + 35);
        const bend = Math.acos(clamp(ax * bx + az * bz, -1, 1));
        const gap = player.s - r.s; // positive = player is ahead
        c.pedal = clamp(this.skill + clamp(gap / 150, -0.4, 0.5), 0, 1);
        c.boost = gap > 25 && r.boost > 30 && bend < 0.4;
        if (bend > 0.6 && r.speed > 30 - bend * 8) c.brake = 0.6;
        if (gap < -90) c.brake = Math.max(c.brake, 0.3); // don't run away from the player
      } else {
        if (this.trick === null) {
          const roll = Math.random();
          this.trick = roll < 0.3 ? 'tailwhip' : roll < 0.6 ? 'superman' : 'none';
        }
        const height = r.pos[1] - t.heightAt(r.pos[0], r.pos[2]);
        if (this.trick === 'tailwhip') c.tailwhip = height > 2.5 && r.airTime < 0.4;
        if (this.trick === 'superman') c.superman = height > 3 || r.vel[1] > 0;
      }

      this.punchCooldown -= dt;
      if (this.punchCooldown <= 0 && !player.crashed) {
        const side = r.sideOf(player);
        if (side && Math.random() < this.aggression) {
          c.punch = side;
          this.punchCooldown = 4 + Math.random() * 5;
        } else if (side) {
          this.punchCooldown = 1;
        }
      }
      return c;
    }
  }

  DH.AIController = AIController;
})();
