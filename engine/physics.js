// Simple axis-aligned bounding box physics: gravity, per-axis collision resolution, bounce, friction.
// Bodies are AABBs sized from entity.scale (rotation is ignored for collision).
(function () {
  const TE = window.TE;
  const EPS = 1e-4;

  class Physics {
    constructor() {
      this.gravity = -25;
      this.bodies = [];
    }

    addBody(entity, opts = {}) {
      const body = {
        entity,
        static: !!opts.static,
        half: opts.half || entity.scale.map((s) => s / 2),
        velocity: [0, 0, 0],
        restitution: opts.restitution ?? 0,
        friction: opts.friction ?? 0,
        grounded: false,
        ignoreBody: null, // temporarily skip collisions with this body...
        ignoreTime: 0, // ...for this many seconds
      };
      entity.body = body;
      this.bodies.push(body);
      return body;
    }

    removeBody(body) {
      const i = this.bodies.indexOf(body);
      if (i >= 0) this.bodies.splice(i, 1);
      body.entity.body = null;
    }

    _overlap(a, b) {
      const pa = a.entity.position, pb = b.entity.position;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(pa[k] - pb[k]) >= a.half[k] + b.half[k] - EPS) return false;
      }
      return true;
    }

    _ignored(a, b) {
      return (a.ignoreBody === b && a.ignoreTime > 0) || (b.ignoreBody === a && b.ignoreTime > 0);
    }

    step(dt) {
      for (const b of this.bodies) {
        if (b.static) continue;
        if (b.ignoreTime > 0) b.ignoreTime -= dt;
        const p = b.entity.position, v = b.velocity;
        v[1] += this.gravity * dt;
        b.grounded = false;

        // Move one axis at a time so we know which face we hit.
        for (let axis = 0; axis < 3; axis++) {
          const d = v[axis] * dt;
          if (d === 0) continue;
          p[axis] += d;
          for (const o of this.bodies) {
            if (o === b || this._ignored(b, o) || !this._overlap(b, o)) continue;
            const op = o.entity.position;
            if (d > 0) {
              p[axis] = op[axis] - o.half[axis] - b.half[axis];
            } else {
              p[axis] = op[axis] + o.half[axis] + b.half[axis];
              if (axis === 1) b.grounded = true;
            }
            const bounce = -v[axis] * b.restitution;
            v[axis] = Math.abs(bounce) > 1.5 ? bounce : 0;
          }
        }

        if (b.grounded && b.friction > 0) {
          const f = Math.max(0, 1 - b.friction * dt);
          v[0] *= f;
          v[2] *= f;
        }
      }
    }
  }

  TE.Physics = Physics;
})();
