// Demo game: first-person gem collector built on the T-Engine.
(function () {
  const { Engine, Entity, geometry, vec3 } = TE;
  const canvas = document.getElementById('game');
  const hud = {
    overlay: document.getElementById('overlay'),
    score: document.getElementById('score'),
    fps: document.getElementById('fps'),
    message: document.getElementById('message'),
  };

  let engine;
  try {
    engine = new Engine(canvas);
  } catch (err) {
    hud.overlay.innerHTML = '<h1>Could not start</h1><p>' + err.message + '</p>';
    throw err;
  }
  const { scene, physics, input, camera, renderer } = engine;

  const meshes = {
    box: renderer.createMesh(geometry.box()),
    sphere: renderer.createMesh(geometry.sphere()),
  };

  // Deterministic random so the level is the same every load.
  let seed = 1337;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const range = (a, b) => a + rand() * (b - a);

  function addBlock(position, size, color, checker = 1) {
    const e = scene.add(new Entity({ mesh: meshes.box, position, scale: size, color, checker }));
    physics.addBody(e, { static: true });
    return e;
  }

  // ---------- Level ----------
  addBlock([0, -0.5, 0], [80, 1, 80], [0.5, 0.68, 0.42], 0.5); // ground
  for (const [x, z, w, d] of [[0, -40, 81, 1], [0, 40, 81, 1], [-40, 0, 1, 81], [40, 0, 1, 81]]) {
    addBlock([x, 1.5, z], [w, 4, d], [0.75, 0.72, 0.68]); // boundary walls
  }

  const palette = [[0.85, 0.45, 0.35], [0.4, 0.6, 0.85], [0.9, 0.8, 0.45], [0.6, 0.5, 0.8], [0.9, 0.9, 0.9]];
  for (let placed = 0; placed < 30; ) {
    const x = range(-36, 36), z = range(-36, 36);
    if (Math.hypot(x, z) < 13 || Math.hypot(x, z - 20) < 5) continue;
    const h = range(1, 7), w = range(1.5, 4), d = range(1.5, 4);
    addBlock([x, h / 2, z], [w, h, d], palette[Math.floor(rand() * palette.length)]);
    placed++;
  }

  // Spiral of floating platforms around the center, each one a jump higher than the last.
  const gemSpots = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 0.6, top = 1.2 * (i + 1);
    const p = [Math.sin(a) * 8, top - 0.25, Math.cos(a) * 8];
    addBlock(p, [3, 0.5, 3], [0.95, 0.95, 0.95], 0);
    gemSpots.push([p[0], top + 0.8, p[2]]);
  }
  addBlock([0, 5, 0], [1.2, 10, 1.2], [0.55, 0.55, 0.6]); // central column
  const insideBlock = (p) =>
    physics.bodies.some((b) => b.entity.position.every((c, k) => Math.abs(p[k] - c) < b.half[k] + 0.6));
  while (gemSpots.length < 14) {
    const a = rand() * Math.PI * 2, r = range(15, 32);
    const spot = [Math.sin(a) * r, 0.8, Math.cos(a) * r];
    if (!insideBlock(spot)) gemSpots.push(spot);
  }

  // ---------- Gems ----------
  const gems = gemSpots.map((pos, i) =>
    scene.add(
      new Entity({
        name: 'gem',
        mesh: meshes.box,
        position: pos,
        scale: [0.5, 0.5, 0.5],
        color: [1, 0.85, 0.2],
        emissive: [0.6, 0.45, 0.05],
        shininess: 80,
        onUpdate(dt, e) {
          e.rotation = [0.6, engine.time * 2 + i, 0];
          e.position[1] = pos[1] + Math.sin(engine.time * 2.5 + i) * 0.15;
        },
      })
    )
  );
  let collected = 0;
  const totalGems = gems.length;

  // ---------- Player ----------
  const SPAWN = [0, 1, 20];
  const player = scene.add(new Entity({ name: 'player', position: SPAWN, scale: [0.6, 1.8, 0.6], visible: false }));
  const body = physics.addBody(player);
  const EYE_HEIGHT = 0.7; // above the body's center

  function respawn() {
    player.position = [...SPAWN];
    body.velocity = [0, 0, 0];
    camera.yaw = 0;
    camera.pitch = 0;
  }

  // ---------- Thrown crates ----------
  const crates = [];
  function throwCrate() {
    const dir = camera.forward();
    const crate = scene.add(
      new Entity({
        mesh: meshes.box,
        position: vec3.add(camera.position, vec3.scale(dir, 1.2)),
        scale: [0.7, 0.7, 0.7],
        color: [0.7, 0.5, 0.3],
        checker: 3,
      })
    );
    const cb = physics.addBody(crate, { restitution: 0.3, friction: 5 });
    cb.velocity = vec3.add(vec3.add(vec3.scale(dir, 16), [0, 2, 0]), [body.velocity[0], 0, body.velocity[2]]);
    cb.ignoreBody = body;
    cb.ignoreTime = 0.3;
    crates.push(crate);
    if (crates.length > 40) engine.destroy(crates.shift());
  }

  // ---------- Game logic ----------
  let startTime = null, won = false;

  engine.on('update', (dt) => {
    hud.overlay.style.display = input.locked ? 'none' : 'flex';

    if (input.locked) {
      camera.yaw -= input.mouseDX * 0.0022;
      camera.pitch = Math.max(-1.55, Math.min(1.55, camera.pitch - input.mouseDY * 0.0022));
      if (input.clicked) throwCrate();
    }

    // WASD movement relative to where the camera faces (flattened to the ground plane).
    const fwd = [-Math.sin(camera.yaw), 0, -Math.cos(camera.yaw)];
    const right = camera.right();
    const mz = input.isDown('KeyW', 'ArrowUp') - input.isDown('KeyS', 'ArrowDown');
    const mx = input.isDown('KeyD', 'ArrowRight') - input.isDown('KeyA', 'ArrowLeft');
    const wish = vec3.normalize([fwd[0] * mz + right[0] * mx, 0, fwd[2] * mz + right[2] * mx]);
    const speed = input.isDown('ShiftLeft', 'ShiftRight') ? 10 : 6;
    const k = 1 - Math.exp(-(body.grounded ? 14 : 3) * dt); // less control in the air
    body.velocity[0] += (wish[0] * speed - body.velocity[0]) * k;
    body.velocity[2] += (wish[2] * speed - body.velocity[2]) * k;

    if (body.grounded && input.isDown('Space')) body.velocity[1] = 9;
    if (input.wasPressed('KeyR') || player.position[1] < -20) respawn();

    if (startTime === null && (mx || mz)) startTime = engine.time;

    // Gem pickup
    for (const gem of gems) {
      if (scene.entities.includes(gem) && vec3.distance(gem.position, player.position) < 1.3) {
        engine.destroy(gem);
        collected++;
        if (collected === totalGems && !won) {
          won = true;
          const secs = (engine.time - (startTime ?? engine.time)).toFixed(1);
          hud.message.textContent = `All gems collected in ${secs}s!`;
          hud.message.style.display = 'block';
        }
      }
    }

    for (const c of [...crates]) {
      if (c.position[1] < -20) {
        crates.splice(crates.indexOf(c), 1);
        engine.destroy(c);
      }
    }

    hud.score.textContent = `Gems: ${collected} / ${totalGems}`;
    hud.fps.textContent = `${engine.fps} FPS`;
  });

  engine.on('lateUpdate', () => {
    camera.position = [player.position[0], player.position[1] + EYE_HEIGHT, player.position[2]];
  });

  respawn();
  engine.start();
})();
