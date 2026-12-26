// Entities, the scene container, and the camera.
(function () {
  const TE = window.TE;

  class Entity {
    constructor(opts = {}) {
      this.name = opts.name || '';
      this.mesh = opts.mesh || null;
      this.position = opts.position ? [...opts.position] : [0, 0, 0];
      this.rotation = opts.rotation ? [...opts.rotation] : [0, 0, 0]; // euler radians
      this.quaternion = opts.quaternion ? [...opts.quaternion] : null; // if set, used instead of rotation
      this.scale = opts.scale ? [...opts.scale] : [1, 1, 1];
      this.material = {
        color: opts.color || [1, 1, 1],
        emissive: opts.emissive || [0, 0, 0],
        checker: opts.checker ?? 0, // checker tiles per world unit (0 = off)
        shininess: opts.shininess ?? 32,
      };
      this.visible = opts.visible ?? true;
      this.castShadow = opts.castShadow ?? true;
      this.overlay = opts.overlay ?? false; // drawn on top of everything (editor gizmos)
      this.parent = opts.parent || null; // position/rotation/scale are relative to the parent
      this.body = null; // set by Physics.addBody
      this.onUpdate = opts.onUpdate || null; // (dt, entity) => void
    }

    get matrix() {
      const local = this.quaternion
        ? TE.mat4.fromQTS(this.position, this.quaternion, this.scale)
        : TE.mat4.fromTRS(this.position, this.rotation, this.scale);
      return this.parent ? TE.mat4.multiply(this.parent.matrix, local) : local;
    }
  }

  class Scene {
    constructor() {
      this.entities = [];
      this.light = {
        direction: TE.vec3.normalize([0.45, 0.8, 0.3]), // points toward the sun
        color: [1.0, 0.95, 0.85],
        ambient: [0.35, 0.4, 0.5],
      };
      this.fog = { color: [0.62, 0.78, 0.95], density: 0.012 };
      this.sky = null; // optional { zenith: [r,g,b], horizon: [r,g,b] } gradient sky with sun disk
    }

    add(entity) {
      this.entities.push(entity);
      return entity;
    }

    remove(entity) {
      const i = this.entities.indexOf(entity);
      if (i >= 0) this.entities.splice(i, 1);
    }
  }

  class Camera {
    constructor() {
      this.position = [0, 2, 5];
      this.yaw = 0; // 0 = looking toward -Z
      this.pitch = 0;
      this.fov = (70 * Math.PI) / 180;
      this.near = 0.05;
      this.far = 500;
      this.orientation = null; // optional quaternion; overrides yaw/pitch (allows roll)
      this.shiftY = 0; // off-axis projection: moves the image up (+) or down (-) in NDC units
    }

    forward() {
      if (this.orientation) return TE.quat.rotate(this.orientation, [0, 0, -1]);
      const cp = Math.cos(this.pitch);
      return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }

    up() {
      return this.orientation ? TE.quat.rotate(this.orientation, [0, 1, 0]) : [0, 1, 0];
    }

    right() {
      if (this.orientation) return TE.quat.rotate(this.orientation, [1, 0, 0]);
      return [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    }

    viewProjection(aspect) {
      const { mat4, vec3 } = TE;
      const view = mat4.lookAt(this.position, vec3.add(this.position, this.forward()), this.up());
      const proj = mat4.perspective(this.fov, aspect, this.near, this.far);
      proj[9] = -this.shiftY;
      return mat4.multiply(proj, view);
    }
  }

  TE.Entity = Entity;
  TE.Scene = Scene;
  TE.Camera = Camera;
})();
