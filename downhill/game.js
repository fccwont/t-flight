// Race manager: builds the world, runs countdown -> race -> results, drives the chase camera and HUD.
(function () {
  const DH = window.DH;
  const { Engine, Entity, geometry } = TE;
  const $ = (id) => document.getElementById(id);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const RIVALS = [
    ['Blaze', [0.9, 0.2, 0.15], 0.97],
    ['Nitro', [0.95, 0.75, 0.1], 0.93],
    ['Viper', [0.2, 0.75, 0.3], 0.9],
    ['Rocco', [0.6, 0.3, 0.8], 0.88],
    ['Dusty', [0.75, 0.5, 0.3], 0.85],
    ['Kira', [0.95, 0.4, 0.7], 0.92],
    ['Moose', [0.35, 0.35, 0.4], 0.82],
  ];
  // Starting grid: [distance along track, lateral offset]
  const GRID = [[30, -4.5], [30, -1.5], [30, 1.5], [30, 4.5], [25, -4.5], [25, -1.5], [25, 1.5], [25, 4.5]];
  const PLAYER_SLOT = 5;

  const ordinal = (n) => {
    const suffix = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (suffix[(v - 20) % 10] || suffix[v] || suffix[0]);
  };
  const fmtTime = (t) => {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  };

  function init() {
    const engine = new Engine($('game'), { pointerLock: false });
    const { scene, input, camera, renderer } = engine;
    scene.fog = { color: [0.68, 0.8, 0.94], density: 0.0045 };
    scene.light.direction = TE.vec3.normalize([0.5, 0.9, 0.25]);
    renderer.shadowRange = 40;
    camera.far = 900;

    const meshes = { box: renderer.createMesh(geometry.box()) };
    const bikeMeshes = DH.buildBikeMeshes(renderer);

    const track = DH.buildTrack(7);
    scene.add(new Entity({ mesh: renderer.createMesh(track.terrain), shininess: 6 }));
    scene.add(new Entity({ mesh: renderer.createMesh(track.scenery), shininess: 10 }));
    for (const g of track.gates) scene.add(new Entity({ mesh: meshes.box, ...g }));

    // ---------- Riders ----------
    const player = new DH.Rider(engine, track, bikeMeshes, { name: 'You', color: [0.15, 0.5, 1], isPlayer: true });
    const ais = RIVALS.map(([name, color, skill]) => {
      const rider = new DH.Rider(engine, track, bikeMeshes, { name, color });
      return new DH.AIController(rider, track, skill);
    });
    const riders = [player, ...ais.map((a) => a.rider)];

    // ---------- HUD ----------
    const dots = riders.map((r) => {
      const d = document.createElement('div');
      d.className = 'dot' + (r.isPlayer ? ' me' : '');
      d.style.background = `rgb(${r.color.map((v) => Math.round(v * 255)).join(',')})`;
      $('progress').appendChild(d);
      return d;
    });
    let trickTimer = 0;
    player.onEvent = (text, kind) => {
      const el = $('trick');
      el.textContent = text;
      el.className = kind;
      trickTimer = 1.8;
    };

    // ---------- Race state ----------
    let state = 'intro', countdown = 0, raceTime = 0, doneTimer = 0, goTimer = 0;
    let wasOnGround = true;
    const blockedKeys = new Set();

    function startRace() {
      const slots = GRID.filter((_, i) => i !== PLAYER_SLOT).sort(() => Math.random() - 0.5);
      player.resetRace(...GRID[PLAYER_SLOT]);
      ais.forEach((ai, i) => ai.rider.resetRace(...slots[i]));
      for (const r of riders) r._updateVisual(0);
      state = 'countdown';
      countdown = 3.5;
      camPos = null;
      raceTime = 0;
      camPos = null;
      camYaw = player.yaw;
      $('intro').style.display = 'none';
      $('results').style.display = 'none';
    }

    function playerControls() {
      // Keys already held when leaving the ground don't trigger tricks until released,
      // so pedalling or steering into a jump doesn't flip you by accident.
      const held = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (wasOnGround && !player.onGround) for (const k of held) if (input.keys.has(k)) blockedKeys.add(k);
      if (player.onGround) blockedKeys.clear();
      for (const k of [...blockedKeys]) if (!input.keys.has(k)) blockedKeys.delete(k);
      wasOnGround = player.onGround;
      const down = (...codes) => codes.some((k) => input.keys.has(k) && !blockedKeys.has(k));

      if (player.finished) return { steer: 0, pedal: 0, brake: 0.5, flip: 0 };
      const up = down('KeyW', 'ArrowUp'), back = down('KeyS', 'ArrowDown');
      return {
        steer: down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'),
        pedal: up ? 1 : 0,
        brake: back ? 1 : 0,
        flip: back - up,
        boost: input.isDown('ShiftLeft', 'ShiftRight'),
        jump: input.wasPressed('Space'),
        tailwhip: input.isDown('KeyJ'),
        superman: input.isDown('KeyK'),
        punch: input.wasPressed('KeyQ') ? -1 : input.wasPressed('KeyE') ? 1 : 0,
      };
    }

    function resolvePunches() {
      for (const r of riders) {
        if (!r.justPunched) continue;
        r.justPunched = false;
        const target = riders.find((o) => r.sideOf(o) === r.punchSide);
        if (!target) continue;
        target.getHit(r);
        if (r.isPlayer) {
          r.score += 100;
          r.boost = Math.min(100, r.boost + 15);
          player.onEvent(`Knocked out ${target.name}!  +100`, 'good');
        }
      }
    }

    function resolveBumps() {
      for (let i = 0; i < riders.length; i++) {
        for (let j = i + 1; j < riders.length; j++) {
          const a = riders[i], b = riders[j];
          if (a.crashed || b.crashed || !a.onGround || !b.onGround) continue;
          const dx = b.pos[0] - a.pos[0], dz = b.pos[2] - a.pos[2], d = Math.hypot(dx, dz);
          if (d >= 1 || d === 0) continue;
          const push = (1 - d) / 2;
          a.pos[0] -= (dx / d) * push; a.pos[2] -= (dz / d) * push;
          b.pos[0] += (dx / d) * push; b.pos[2] += (dz / d) * push;
        }
      }
    }

    const standings = () =>
      [...riders].sort((a, b) => b.finished - a.finished || (a.finished ? a.finishTime - b.finishTime : b.s - a.s));

    function showResults() {
      const rows = standings()
        .map((r, i) => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${ordinal(i + 1)}</td><td>${r.name}</td>` +
          `<td>${r.finished ? fmtTime(r.finishTime) : 'riding...'}</td><td>${r.isPlayer ? r.score + ' pts' : ''}</td></tr>`)
        .join('');
      $('results').innerHTML = `<h1>${ordinal(standings().indexOf(player) + 1)} place!</h1><table>${rows}</table>` +
        `<p>Press <b>Enter</b> to race again</p>`;
      $('results').style.display = 'block';
    }

    engine.on('update', (dt) => {
      if (state === 'intro') {
        if (input.wasPressed('Enter') || input.wasPressed('Space')) startRace();
        return;
      }
      if (state === 'countdown') {
        countdown -= dt;
        $('center').textContent = Math.ceil(countdown - 0.5) > 0 ? Math.ceil(countdown - 0.5) : '';
        if (countdown <= 0.5) {
          state = 'race';
          goTimer = 1;
          $('center').textContent = 'GO!';
        }
        return;
      }

      if (!player.finished) raceTime += dt;
      if (goTimer > 0 && (goTimer -= dt) <= 0) $('center').textContent = '';

      for (const ai of ais) ai.rider.update(dt, ai.controls(dt, player));
      if (input.wasPressed('KeyR') && !player.crashed && !player.finished) player.placeAt(player.s, 0);
      player.update(dt, autopilot ? autopilot.controls(dt, player) : playerControls());
      resolvePunches();
      resolveBumps();

      for (const r of riders) {
        if (!r.finished && r.s >= track.finishS) {
          r.finished = true;
          r.finishTime = raceTime;
          if (r.isPlayer) {
            state = 'done';
            doneTimer = 2;
            $('center').textContent = 'FINISH!';
          }
        }
      }

      if (state === 'done') {
        if (doneTimer > 0 && (doneTimer -= dt) <= 0) $('center').textContent = '';
        if (doneTimer <= 0) showResults();
        if (input.wasPressed('Enter')) startRace();
      }
    });

    // ---------- Chase camera ----------
    let camPos = null, camYaw = 0, fov = 72;
    engine.on('lateUpdate', (dt) => {
      const r = player;
      let look;
      if (state === 'intro') {
        // Showroom: slowly orbit the player's bike.
        const a = engine.time * 0.3 + 2.2;
        camPos = [r.pos[0] + Math.sin(a) * 2.4, r.pos[1] + 1.0, r.pos[2] + Math.cos(a) * 2.4];
        look = [r.pos[0], r.pos[1] + 0.65, r.pos[2]];
      } else {
        if (!r.crashed) camYaw += DH.wrapAngle(r.travelYaw - camYaw) * Math.min(1, dt * 4);
        const bx = Math.sin(camYaw), bz = Math.cos(camYaw);
        const want = [r.pos[0] + bx * 5.2, r.pos[1] + 2.1, r.pos[2] + bz * 5.2];
        if (!camPos) camPos = want;
        const k = 1 - Math.exp(-10 * dt), ky = 1 - Math.exp(-6 * dt);
        camPos = [camPos[0] + (want[0] - camPos[0]) * k, camPos[1] + (want[1] - camPos[1]) * ky, camPos[2] + (want[2] - camPos[2]) * k];
        look = [r.pos[0] - bx * 3.5, r.pos[1] + 1.0, r.pos[2] - bz * 3.5];
      }
      camPos[1] = Math.max(camPos[1], track.heightAt(camPos[0], camPos[2]) + 0.4);
      const d = TE.vec3.normalize(TE.vec3.sub(look, camPos));
      camera.position = camPos;
      camera.yaw = Math.atan2(-d[0], -d[2]);
      camera.pitch = Math.asin(d[1]);
      const wantFov = 72 + Math.min(r.currentSpeed, 40) * 0.35 + (r.boosting && r.onGround ? 8 : 0);
      fov += (wantFov - fov) * Math.min(1, dt * 3);
      camera.fov = (fov * Math.PI) / 180;

      // HUD
      const place = standings().indexOf(player) + 1;
      $('pos').innerHTML = `${place}<sup>${ordinal(place).slice(-2)}</sup><span>/${riders.length}</span>`;
      $('time').textContent = fmtTime(raceTime);
      $('speed').textContent = Math.round(r.currentSpeed * 3.6);
      $('boostfill').style.width = `${r.boost}%`;
      $('boostfill').className = r.boosting ? 'on' : '';
      $('score').textContent = `${r.score} pts`;
      riders.forEach((rd, i) => (dots[i].style.top = `${clamp(rd.s / track.finishS, 0, 1) * 100}%`));
      if (trickTimer > 0 && (trickTimer -= dt) <= 0) $('trick').className = 'hidden';
    });

    // downhill.html#demo lets the AI ride for you; #demo=40 also fast-forwards 40 seconds.
    const demo = location.hash.match(/^#demo(?:=(\d+))?/);
    const autopilot = demo ? new DH.AIController(player, track, 1) : null;

    // Show the riders on the grid behind the intro screen.
    startRace();
    if (!autopilot) {
      state = 'intro';
      $('intro').style.display = 'block';
    } else if (demo[1]) {
      for (let i = 0; i < +demo[1] * 60; i++) {
        engine._emit('update', 1 / 60);
        engine._emit('lateUpdate', 1 / 60);
      }
    }
    $('loading').style.display = 'none';
    engine.start();
  }

  // Let the "loading" text paint before the (slightly slow) world generation.
  setTimeout(() => {
    try {
      init();
    } catch (err) {
      $('loading').textContent = 'Error: ' + err.message;
      throw err;
    }
  }, 30);
})();
