// Ties everything together and runs the game loop.
// Events: engine.on('update', dt => ...) runs before physics, 'lateUpdate' after physics (camera follow etc).
(function () {
  const TE = window.TE;

  class Engine {
    // opts.pointerLock (default true): capture the mouse when the canvas is clicked.
    constructor(canvas, opts = {}) {
      this.renderer = new TE.Renderer(canvas);
      this.input = new TE.Input(canvas, opts);
      this.scene = new TE.Scene();
      this.camera = new TE.Camera();
      this.physics = new TE.Physics();
      this.maxPhysicsStep = 1 / 120;
      this.simulate = true; // false = edit mode: no 'update', entity scripts or physics (lateUpdate + render still run)
      this.time = 0;
      this.fps = 0;
      this._handlers = {};
      this._last = 0;
      this._frames = 0;
      this._fpsTimer = 0;
    }

    on(event, fn) {
      (this._handlers[event] || (this._handlers[event] = [])).push(fn);
    }

    _emit(event, dt) {
      for (const fn of this._handlers[event] || []) fn(dt);
    }

    // Remove an entity from the scene and physics world.
    destroy(entity) {
      if (entity.body) this.physics.removeBody(entity.body);
      this.scene.remove(entity);
    }

    start() {
      const loop = (t) => {
        const dt = this._last ? Math.min((t - this._last) / 1000, 0.1) : 0;
        this._last = t;
        this.time += dt;
        this._tick(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }

    _tick(dt) {
      if (this.simulate) {
        this._emit('update', dt);
        for (const e of [...this.scene.entities]) if (e.onUpdate) e.onUpdate(dt, e);

        // Substep physics so fast objects don't tunnel, regardless of the monitor's refresh rate.
        const steps = Math.max(1, Math.ceil(dt / this.maxPhysicsStep));
        for (let i = 0; i < steps; i++) this.physics.step(dt / steps);
      }

      this._emit('lateUpdate', dt);
      this.renderer.render(this.scene, this.camera);
      this.input.endFrame();

      this._frames++;
      this._fpsTimer += dt;
      if (this._fpsTimer >= 0.5) {
        this.fps = Math.round(this._frames / this._fpsTimer);
        this._frames = 0;
        this._fpsTimer = 0;
      }
    }
  }

  TE.Engine = Engine;
})();
