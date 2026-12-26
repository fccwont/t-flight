// Project assets: primitives, script templates, and the example / new scenes (plain scene data).
(function () {
  const ED = window.TE.ED;

  // Assets the Project panel can create. make() returns partial serialized object data.
  ED.assets = [
    { key: 'cube', label: 'Cube', icon: '■', make: () => ({ name: 'Cube', kind: 'mesh', mesh: 'box' }) },
    { key: 'sphere', label: 'Sphere', icon: '●', make: () => ({ name: 'Sphere', kind: 'mesh', mesh: 'sphere' }) },
    { key: 'cylinder', label: 'Cylinder', icon: '▮', make: () => ({ name: 'Cylinder', kind: 'mesh', mesh: 'cylinder' }) },
    { key: 'cone', label: 'Cone', icon: '▲', make: () => ({ name: 'Cone', kind: 'mesh', mesh: 'cone' }) },
    { key: 'torus', label: 'Torus', icon: '◯', make: () => ({ name: 'Torus', kind: 'mesh', mesh: 'torus' }) },
    {
      key: 'plane', label: 'Plane', icon: '▬',
      make: () => ({ name: 'Plane', kind: 'mesh', mesh: 'box', transform: { scale: [10, 0.1, 10] }, material: { checker: 1 } }),
    },
    { key: 'camera', label: 'Camera', icon: '▣', make: () => ({ name: 'Camera', kind: 'camera', camera: { fov: 70 } }) },
    { key: 'empty', label: 'Empty', icon: '◌', make: () => ({ name: 'GameObject', kind: 'empty' }) },
  ];

  const BLANK = `// New Script
// Available: entity, object, engine, input, TE, log(...), warn(...), error(...),
//            spawn(mesh, opts), destroy(entity), find(name)
function start() {}

function update(dt) {}

// Optional: runs after physics, before rendering.
// function lateUpdate(dt) {}
`;

  const FPS = `// First Person Controller: mouse look, WASD move, Shift run, Space jump.
// Needs a dynamic Rigidbody. In Play mode click the view to capture the mouse (Esc releases).
// Available: entity, engine, input, TE, log(...)
const walkSpeed = 5, runSpeed = 9, jumpSpeed = 9;
const sensitivity = 0.0022, eyeHeight = 0.7;
let yaw = 0, pitch = 0, spawnPoint;

function start() {
  yaw = entity.rotation[1];
  pitch = entity.rotation[0];
  spawnPoint = [...entity.position];
  if (!entity.body) warn('First Person Controller needs a dynamic Rigidbody');
}

function update(dt) {
  yaw -= input.mouseDX * sensitivity;
  pitch = Math.max(-1.55, Math.min(1.55, pitch - input.mouseDY * sensitivity));
  entity.rotation = [0, yaw, 0];

  const body = entity.body;
  if (!body) return;
  // WASD relative to where we look, flattened to the ground.
  const fwd = [-Math.sin(yaw), 0, -Math.cos(yaw)], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const mz = input.isDown('KeyW', 'ArrowUp') - input.isDown('KeyS', 'ArrowDown');
  const mx = input.isDown('KeyD', 'ArrowRight') - input.isDown('KeyA', 'ArrowLeft');
  const wish = TE.vec3.normalize([fwd[0] * mz + right[0] * mx, 0, fwd[2] * mz + right[2] * mx]);
  const speed = input.isDown('ShiftLeft', 'ShiftRight') ? runSpeed : walkSpeed;
  const k = 1 - Math.exp(-(body.grounded ? 14 : 3) * dt); // less control in the air
  body.velocity[0] += (wish[0] * speed - body.velocity[0]) * k;
  body.velocity[2] += (wish[2] * speed - body.velocity[2]) * k;
  if (body.grounded && input.isDown('Space')) body.velocity[1] = jumpSpeed;

  if (entity.position[1] < -20) { // fell off the world
    entity.position = [...spawnPoint];
    body.velocity = [0, 0, 0];
  }
}

// After physics: drive the game camera from the body.
function lateUpdate(dt) {
  const cam = engine.camera;
  cam.position = [entity.position[0], entity.position[1] + eyeHeight, entity.position[2]];
  cam.yaw = yaw;
  cam.pitch = pitch;
}
`;

  const ROTATOR = `// Rotator: spins the object around its Y axis.
// Available: entity, engine, input, TE, log(...)
const degreesPerSecond = 90;

function start() {}

function update(dt) {
  entity.rotation[1] += degreesPerSecond * Math.PI / 180 * dt;
}
`;

  const BOUNCER = `// Bouncer: bobs the object up and down.
// Available: entity, engine, input, TE, log(...)
const height = 0.5, speed = 2.5;
let baseY = 0, t = 0;

function start() {
  baseY = entity.position[1];
}

function update(dt) {
  t += dt;
  entity.position[1] = baseY + Math.sin(t * speed) * height;
}
`;

  const SPAWNER = `// Spawner: drops a random colored ball every interval seconds.
// Available: entity, engine, input, TE, log(...), spawn(mesh, opts), destroy(entity)
const interval = 1.2, lifetime = 8;
let timer = 0;

function start() {
  log('Spawner ready');
}

function update(dt) {
  timer += dt;
  if (timer < interval) return;
  timer = 0;
  const p = entity.position;
  spawn('sphere', {
    name: 'Ball',
    position: [p[0] + Math.random() - 0.5, p[1], p[2] + Math.random() - 0.5],
    scale: [0.5, 0.5, 0.5],
    color: [Math.random(), Math.random(), Math.random()],
    rigidbody: { restitution: 0.6, friction: 2 },
    lifetime,
  });
}
`;

  // needsRigidbody: the template adds a Rigidbody when the object has none.
  ED.scriptTemplates = [
    { key: 'fps', label: 'First Person Controller', icon: '#', code: FPS, rigidbody: { size: [0.6, 1.8, 0.6], friction: 0 } },
    { key: 'rotator', label: 'Rotator', icon: '#', code: ROTATOR },
    { key: 'bouncer', label: 'Bouncer', icon: '#', code: BOUNCER },
    { key: 'spawner', label: 'Spawner', icon: '#', code: SPAWNER },
    { key: 'blank', label: 'New Script', icon: '#', code: BLANK },
  ];
  ED.scriptCode = (key) => (ED.scriptTemplates.find((t) => t.key === key) || ED.scriptTemplates[4]).code;

  // ---------- Scenes ----------
  function sceneBuilder() {
    const objects = [];
    let id = 1;
    const add = (o) => {
      const d = Object.assign({ id: id++, parent: null, active: true, kind: 'mesh', mesh: null, rigidbody: null, camera: null, scripts: [] }, o);
      d.transform = Object.assign({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, o.transform);
      d.material = Object.assign({ color: [0.8, 0.8, 0.8], emissive: [0, 0, 0], checker: 0, shininess: 32, castShadow: true }, o.material);
      objects.push(d);
      return d;
    };
    // Shorthand for a mesh object.
    const mesh = (name, type, position, scale, color, extra = {}) =>
      add(Object.assign({}, extra, { name, mesh: type, transform: { position, scale }, material: Object.assign({ color }, extra.material) }));
    return { objects, add, mesh };
  }

  const STATIC = { enabled: true, static: true, restitution: 0, friction: 0, size: [1, 1, 1] };
  const dynamic = (o) => Object.assign({ enabled: true, static: false, restitution: 0, friction: 4, size: [1, 1, 1] }, o);

  ED.exampleScene = function () {
    const { objects, add, mesh } = sceneBuilder();
    add({
      name: 'Main Camera', kind: 'camera', transform: { position: [0, 1.6, 8] }, camera: { fov: 70 },
      material: { castShadow: false },
      rigidbody: dynamic({ friction: 0, size: [0.6, 1.8, 0.6] }), scripts: [FPS],
    });
    mesh('Ground', 'box', [0, -0.25, 0], [40, 0.5, 40], [0.45, 0.6, 0.4], { rigidbody: STATIC, material: { checker: 0.5 } });
    const wall = [0.72, 0.7, 0.66];
    mesh('Wall North', 'box', [0, 0.5, -20], [40, 1, 0.5], wall, { rigidbody: STATIC });
    mesh('Wall South', 'box', [0, 0.5, 20], [40, 1, 0.5], wall, { rigidbody: STATIC });
    mesh('Wall East', 'box', [20, 0.5, 0], [0.5, 1, 40], wall, { rigidbody: STATIC });
    mesh('Wall West', 'box', [-20, 0.5, 0], [0.5, 1, 40], wall, { rigidbody: STATIC });

    // Crate stacks (dynamic rigidbodies).
    const crate = (n, p, c) => mesh('Crate ' + n, 'box', p, [1, 1, 1], c, { rigidbody: dynamic(), material: { checker: 2 } });
    crate(1, [4, 0.5, -3], [0.85, 0.35, 0.3]);
    crate(2, [4, 1.5, -3], [0.95, 0.6, 0.25]);
    crate(3, [4, 2.5, -3], [0.95, 0.85, 0.35]);
    crate(4, [-4.55, 0.5, -3], [0.35, 0.55, 0.9]);
    crate(5, [-3.45, 0.5, -3], [0.45, 0.4, 0.85]);
    crate(6, [-4, 1.5, -3], [0.65, 0.4, 0.85]);

    // Stairs up to a platform (jump up each step).
    for (let i = 0; i < 4; i++) {
      const h = 0.4 * (i + 1);
      mesh('Step ' + (i + 1), 'box', [9, h / 2, -2 - i], [2, h, 1], [0.8, 0.8, 0.82], { rigidbody: STATIC });
    }
    mesh('Platform', 'box', [9, 1, -7.5], [4, 2, 3], [0.7, 0.72, 0.78], { rigidbody: STATIC, material: { checker: 1 } });

    mesh('Spinning Ring', 'torus', [0, 2.5, -8], [3, 3, 3], [1, 0.8, 0.25], {
      scripts: [ROTATOR], material: { emissive: [0.25, 0.15, 0], shininess: 80 },
    });

    mesh('Ball 1', 'sphere', [-2, 4, 0], [0.8, 0.8, 0.8], [0.3, 0.6, 0.95], { rigidbody: dynamic({ restitution: 0.6, friction: 1 }) });
    mesh('Ball 2', 'sphere', [0.5, 6, -1], [0.8, 0.8, 0.8], [0.75, 0.35, 0.85], { rigidbody: dynamic({ restitution: 0.6, friction: 1 }) });
    mesh('Ball 3', 'sphere', [2, 5, 1], [0.8, 0.8, 0.8], [0.3, 0.8, 0.7], { rigidbody: dynamic({ restitution: 0.6, friction: 1 }) });

    const pillar = mesh('Pillar', 'cylinder', [-8, 1.5, -6], [1, 3, 1], [0.85, 0.82, 0.75], { rigidbody: STATIC });
    mesh('Cap', 'cone', [0, 0.65, 0], [1.4, 0.3, 1.4], [0.8, 0.35, 0.3], { parent: pillar.id });
    mesh('Bouncy Orb', 'sphere', [-8, 4.4, -6], [0.6, 0.6, 0.6], [0.4, 0.9, 1], {
      scripts: [BOUNCER], material: { emissive: [0.1, 0.4, 0.5], shininess: 90 },
    });
    add({ name: 'Ball Spawner', kind: 'empty', transform: { position: [5, 8, 4] }, scripts: [SPAWNER] });

    return { version: 1, settings: null, objects };
  };

  ED.newScene = function () {
    const { objects, add, mesh } = sceneBuilder();
    add({ name: 'Main Camera', kind: 'camera', transform: { position: [0, 1.5, 6] }, camera: { fov: 70 } });
    mesh('Plane', 'box', [0, -0.05, 0], [10, 0.1, 10], [0.7, 0.7, 0.7], { rigidbody: STATIC, material: { checker: 1 } });
    return { version: 1, settings: null, objects };
  };
})();
