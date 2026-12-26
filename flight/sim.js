// Flight simulator main: builds the island, flies the C172, handles controls, views, weather, HUD and menus.
(function () {
  const FS = window.FS;
  const { Engine, Entity, geometry, vec3, quat } = TE;
  const $ = (id) => document.getElementById(id);
  const DEG = Math.PI / 180, KT = 1.94384, FT = 3.28084;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const approach = (x, target, rate) => x + clamp(target - x, -rate, rate);

  const TIMES = {
    morning: { sun: [0.8, 0.22, -0.35], color: [1.0, 0.82, 0.62], ambient: [0.36, 0.38, 0.48], zenith: [0.24, 0.43, 0.74], horizon: [0.86, 0.8, 0.74] },
    noon: { sun: [0.3, 0.9, 0.25], color: [1.0, 0.96, 0.9], ambient: [0.42, 0.46, 0.56], zenith: [0.16, 0.4, 0.82], horizon: [0.68, 0.8, 0.94] },
    evening: { sun: [-0.85, 0.13, 0.32], color: [1.0, 0.62, 0.36], ambient: [0.3, 0.28, 0.4], zenith: [0.18, 0.24, 0.5], horizon: [0.96, 0.62, 0.42] },
  };
  const WEATHER = {
    clear: { clouds: 0, base: 0, vis: 45000, dim: 1 },
    scattered: { clouds: 0.5, base: 1500, vis: 28000, dim: 1 },
    broken: { clouds: 1.1, base: 900, vis: 14000, dim: 0.8 },
    hazy: { clouds: 0, base: 0, vis: 6000, dim: 0.85 },
  };
  // [label, airport index, runway end, type, distance from threshold (nm)]
  const STARTS = [
    ['Tenby Regional (KTEN) — Runway 36', 0, 0, 'runway'],
    ['Tenby Regional (KTEN) — Runway 18', 0, 1, 'runway'],
    ['Peak Valley (KPEK) — Runway 07 (mountain valley)', 1, 0, 'runway'],
    ['Peak Valley (KPEK) — Runway 25', 1, 1, 'runway'],
    ['Gull Island Strip (X1G) — Runway 02 (grass)', 2, 0, 'runway'],
    ['KTEN Runway 36 — 3 NM final approach', 0, 0, 'final', 3],
    ['KPEK Runway 25 — 4 NM final (between the peaks)', 1, 1, 'final', 4],
    ['X1G Runway 20 — 2 NM final (short grass strip)', 2, 1, 'final', 2],
    ['Cruise — 4,500 ft over the island', 0, 0, 'cruise'],
  ];
  const VIEWS = ['cockpit', 'chase', 'orbit', 'tower', 'flyby'];
  const VIEW_NAMES = { cockpit: 'Cockpit', chase: 'Chase', orbit: 'External (drag to orbit)', tower: 'Tower', flyby: 'Fly-by' };

  function init() {
    const engine = new Engine($('game'), { pointerLock: false });
    const { scene, input, camera, renderer } = engine;
    renderer.logDepth = true;
    renderer.shadowRange = 30;
    camera.near = 0.05;
    camera.far = 60000;
    scene.sky = { zenith: [0.16, 0.4, 0.82], horizon: [0.68, 0.8, 0.94] };

    // ---------- World ----------
    const world = new FS.World();
    scene.add(new Entity({ name: 'terrain', mesh: renderer.createMesh(world.terrainGeometry()), shininess: 4 }));
    scene.add(new Entity({ name: 'airports', mesh: renderer.createMesh(world.airportGeometry()), shininess: 16 }));
    scene.add(new Entity({ name: 'scenery', mesh: renderer.createMesh(world.sceneryGeometry()), shininess: 8 }));
    scene.add(new Entity({ name: 'sea', mesh: renderer.createMesh(geometry.box()), position: [0, -0.5, 0], scale: [150000, 1, 150000], color: [0.1, 0.27, 0.42], shininess: 140, castShadow: false }));
    const cloudEntity = scene.add(new Entity({ name: 'clouds', castShadow: false, emissive: [0.32, 0.32, 0.34], shininess: 2 }));
    const cloudCache = {};

    // PAPI lights and windsocks
    const box = renderer.createMesh(geometry.box());
    const papis = [];
    for (const a of FS.AIRPORTS) {
      for (const lights of a.papiSpots || []) {
        for (let i = 0; i < 4; i++) {
          const e = scene.add(new Entity({ mesh: box, position: lights[i], scale: [3, 1.3, 1.3], castShadow: false, color: [0, 0, 0] }));
          papis.push({ e, angle: [3.5, 3.17, 2.83, 2.5][i] });
        }
      }
    }
    const sockMesh = renderer.createMesh(geometry.merge([
      { geo: geometry.cone(0.5, 1, 10), matrix: TE.mat4.fromTRS([0, 0, -2], [-Math.PI / 2, 0, 0], [1.1, 4, 1.1]), color: [1, 0.45, 0.05] },
      { geo: geometry.cylinder(0.5, 1, 8), matrix: TE.mat4.fromTRS([0, 0, -0.8], [Math.PI / 2, 0, 0], [1.05, 0.5, 1.05]), color: [1, 1, 1] },
    ]));
    const poleMesh = renderer.createMesh(geometry.cylinder(0.5, 1, 6));
    const socks = FS.AIRPORTS.map((a) => {
      const p = a.toWorld(a.length * 0.18, -a.apron * (a.width / 2 + 30));
      scene.add(new Entity({ mesh: poleMesh, position: [p[0], a.elev + 3.5, p[2]], scale: [0.2, 7, 0.2], color: [0.8, 0.8, 0.8] }));
      return scene.add(new Entity({ mesh: sockMesh, position: [p[0], a.elev + 6.8, p[2]] }));
    });

    // ---------- Aircraft ----------
    const fm = new FS.FlightModel(FS.C172);
    const visual = new FS.AircraftVisual(engine);
    const panel = new FS.Panel($('panel'));
    const audio = new FS.Audio();

    // ---------- Settings & state ----------
    const settings = { start: 0, time: 'noon', weather: 'scattered', windDir: 360, windKt: 5, turbulence: false };
    let view = 'cockpit', paused = true, mouseYoke = false, showMap = false, lastTouchdown = null, crashShown = false;
    let look = { yaw: 0, pitch: 0 }, orbit = { yaw: 2.6, pitch: 0.18, dist: 22 }, chasePos = null, flybyPos = null;
    let cockpitFov = 62, msgTimer = 0, accumulator = 0, wind = [0, 0, 0], windDirNow = 0, windKtNow = 0;

    function applyEnvironment() {
      const t = TIMES[settings.time], w = WEATHER[settings.weather];
      scene.light.direction = vec3.normalize(t.sun);
      scene.light.color = t.color.map((c) => c * w.dim);
      scene.light.ambient = t.ambient;
      const grey = settings.weather === 'broken' || settings.weather === 'hazy';
      const horizon = grey ? t.horizon.map((c, i) => c * 0.6 + [0.7, 0.72, 0.75][i] * 0.4) : t.horizon;
      scene.sky.zenith = grey ? t.zenith.map((c, i) => c * 0.5 + [0.55, 0.6, 0.66][i] * 0.5) : t.zenith;
      scene.sky.horizon = horizon;
      scene.fog = { color: horizon, density: 1.75 / w.vis };
      if (!(settings.weather in cloudCache)) {
        const geo = w.clouds ? world.cloudGeometry(w.clouds, w.base) : null;
        cloudCache[settings.weather] = geo ? renderer.createMesh(geo) : null;
      }
      cloudEntity.mesh = cloudCache[settings.weather];
    }

    function startFlight() {
      const [, ai, end, type, nm] = STARTS[settings.start];
      const a = FS.AIRPORTS[ai];
      const c = fm.controls;
      Object.assign(c, { pitch: 0, roll: 0, yaw: 0, brake: 0, parkingBrake: false });
      if (type === 'runway') {
        const s = world.runwayStart(a, end, 20);
        const top = world.groundAt(s.pos[0], s.pos[2]).height;
        Object.assign(c, { throttle: 0, flaps: 0, trim: 0.1 });
        fm.reset([s.pos[0], top + 1.28, s.pos[2]], s.heading, 0, true);
      } else if (type === 'final') {
        const s = world.runwayStart(a, end, 0);
        const d = nm * 1852, hdg = s.heading * DEG;
        const dir = [Math.sin(hdg), 0, -Math.cos(hdg)];
        const alt = a.elev + Math.tan(3 * DEG) * (d + 300) + 4;
        Object.assign(c, { throttle: 0.38, flaps: 1 / 3, trim: 0 });
        fm.reset([s.pos[0] - dir[0] * d, alt, s.pos[2] - dir[2] * d], s.heading, 69 / KT, false, 1, -3);
        fm.flap = c.flaps;
      } else {
        Object.assign(c, { throttle: 0.72, flaps: 0, trim: 0.03 });
        fm.reset([-3000, 4500 / FT, 6000], 20, 97 / KT, false, 2.3, 0);
      }
      fm.power = c.throttle;
      look = { yaw: 0, pitch: 0 };
      chasePos = flybyPos = null;
      lastTouchdown = null;
      crashShown = false;
      accumulator = 0;
      hideMessage();
      message(STARTS[settings.start][0], 3);
    }

    // ---------- Menu ----------
    const sel = $('cfg-start');
    STARTS.forEach((s, i) => sel.add(new Option(s[0], i)));
    function openMenu() {
      paused = true;
      $('menu').style.display = 'block';
      sel.value = settings.start;
      $('cfg-time').value = settings.time;
      $('cfg-weather').value = settings.weather;
      $('cfg-wdir').value = settings.windDir;
      $('cfg-wkt').value = settings.windKt;
      $('cfg-turb').checked = settings.turbulence;
      updateWindLabel();
    }
    function updateWindLabel() {
      $('cfg-wind-label').textContent = `${String($('cfg-wdir').value).padStart(3, '0')}° at ${$('cfg-wkt').value} kt`;
    }
    $('cfg-wdir').oninput = $('cfg-wkt').oninput = updateWindLabel;
    function readMenu() {
      settings.start = +sel.value;
      settings.time = $('cfg-time').value;
      settings.weather = $('cfg-weather').value;
      settings.windDir = +$('cfg-wdir').value;
      settings.windKt = +$('cfg-wkt').value;
      settings.turbulence = $('cfg-turb').checked;
      applyEnvironment();
    }
    $('btn-fly').onclick = () => {
      audio.start();
      readMenu();
      startFlight();
      $('menu').style.display = 'none';
      paused = false;
    };
    $('btn-resume').onclick = () => {
      audio.start();
      readMenu();
      $('menu').style.display = 'none';
      paused = false;
    };

    function message(text, seconds = 3, cls = '') {
      const el = $('msg');
      el.innerHTML = text;
      el.className = cls;
      el.style.display = 'block';
      msgTimer = seconds;
    }
    function hideMessage() {
      $('msg').style.display = 'none';
      msgTimer = 0;
    }

    // ---------- Mouse ----------
    const canvas = $('game');
    let mouse = { x: innerWidth / 2, y: innerHeight / 2 }, dragging = null;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      dragging = { button: e.button, x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mouseup', () => (dragging = null));
    window.addEventListener('mousemove', (e) => {
      mouse = { x: e.clientX, y: e.clientY };
      if (!dragging) return;
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      dragging.x = e.clientX;
      dragging.y = e.clientY;
      if (view === 'cockpit' && dragging.button === 2) {
        look.yaw = clamp(look.yaw - dx * 0.004, -2.6, 2.6);
        look.pitch = clamp(look.pitch - dy * 0.004, -1.1, 1.2);
      } else if (view === 'orbit' && (!mouseYoke || dragging.button === 2)) {
        orbit.yaw -= dx * 0.006;
        orbit.pitch = clamp(orbit.pitch + dy * 0.006, -1.3, 1.45);
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (view === 'orbit') orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.001), 8, 400);
      else if (view === 'cockpit') cockpitFov = clamp(cockpitFov + e.deltaY * 0.02, 25, 95);
    }, { passive: false });

    // ---------- Keyboard (one-shot actions) ----------
    window.addEventListener('keydown', (e) => {
      if ($('menu').style.display === 'block') {
        if (e.code === 'Escape') $('btn-resume').click();
        return;
      }
      const k = e.code;
      if (k === 'Escape') openMenu();
      else if (k === 'KeyP') { paused = !paused; message(paused ? 'PAUSED' : 'Resumed', paused ? 9999 : 1); }
      else if (k === 'Backspace') { e.preventDefault(); startFlight(); }
      else if (k === 'KeyC') setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]);
      else if (/^Digit[1-5]$/.test(k)) setView(VIEWS[+k[5] - 1]);
      else if (k === 'Space') { e.preventDefault(); mouseYoke = !mouseYoke; $('yoke').style.display = mouseYoke ? 'block' : 'none'; }
      else if (k === 'KeyI') panel.visible = !panel.visible;
      else if (k === 'KeyM') { showMap = !showMap; $('map').style.display = showMap ? 'block' : 'none'; }
      else if (k === 'KeyV') { fm.controls.parkingBrake = !fm.controls.parkingBrake; message(fm.controls.parkingBrake ? 'Parking brake SET' : 'Parking brake released', 1.5); }
      else if (k === 'BracketRight') stepFlaps(1);
      else if (k === 'BracketLeft') stepFlaps(-1);
      else if (k === 'KeyU') { audio.toggleMute(); message(audio.muted ? 'Sound off' : 'Sound on', 1.2); }
      else if (k === 'Slash' || k === 'KeyH') $('help').style.display = $('help').style.display === 'block' ? 'none' : 'block';
      else if (k === 'Home') { look = { yaw: 0, pitch: 0 }; cockpitFov = 62; }
    });

    const panelShown = () => view === 'cockpit' && panel.visible;

    function stepFlaps(dir) {
      const notches = FS.C172.flapNotches;
      let i = notches.findIndex((n) => Math.abs(n - fm.controls.flaps) < 0.01);
      if (i < 0) i = 0;
      i = clamp(i + dir, 0, notches.length - 1);
      fm.controls.flaps = notches[i];
      message(`Flaps ${Math.round(notches[i] * 30)}°`, 1.2);
    }

    function setView(v) {
      view = v;
      chasePos = flybyPos = null;
      message(VIEW_NAMES[v], 1.2);
    }

    // ---------- Controls ----------
    const keyAxis = { pitch: 0, roll: 0, yaw: 0 };
    function readControls(dt) {
      const c = fm.controls, I = input;
      const axis = (name, neg, pos, rate = 2.2) => {
        const target = (I.isDown(...pos) ? 1 : 0) - (I.isDown(...neg) ? 1 : 0);
        keyAxis[name] = approach(keyAxis[name], target, (target ? rate : 4) * dt);
        return keyAxis[name];
      };
      let pitch = axis('pitch', ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
      let roll = axis('roll', ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], 2.6);
      let yaw = axis('yaw', ['KeyQ', 'KeyZ'], ['KeyE', 'KeyX'], 2.5);
      if (mouseYoke) {
        // X-Plane style: the mouse position relative to the screen center is the yoke position
        const h3d = innerHeight - (panelShown() ? panel.height : 0), cy = h3d / 2, s = Math.min(innerWidth, h3d) * 0.33;
        roll += clamp((mouse.x - innerWidth / 2) / s, -1, 1);
        pitch += clamp((mouse.y - cy) / s, -1, 1);
        const yk = $('yoke');
        yk.style.left = innerWidth / 2 + 'px';
        yk.style.top = cy + 'px';
      }
      let throttleDelta = (I.isDown('KeyR', 'PageUp') ? 1 : 0) - (I.isDown('KeyF', 'PageDown') ? 1 : 0);
      let brake = I.isDown('KeyB') ? 1 : 0;
      let trimDelta = (I.isDown('KeyT') ? 1 : 0) - (I.isDown('KeyG') ? 1 : 0);

      // Gamepad: left stick = yoke, right stick X = rudder, triggers = throttle, A = brakes, bumpers = flaps
      const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
      if (pad) {
        const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
        roll += dz(pad.axes[0] || 0);
        pitch += dz(pad.axes[1] || 0);
        yaw += dz(pad.axes[2] || 0);
        const b = (i) => pad.buttons[i] && (pad.buttons[i].value || (pad.buttons[i].pressed ? 1 : 0));
        throttleDelta += (b(7) || 0) - (b(6) || 0);
        if (b(0)) brake = 1;
        trimDelta += (b(12) ? 1 : 0) - (b(13) ? 1 : 0);
        padEdges(pad);
      }
      c.pitch = clamp(pitch, -1, 1);
      c.roll = clamp(roll, -1, 1);
      c.yaw = clamp(yaw, -1, 1);
      c.brake = brake;
      c.throttle = clamp(c.throttle + throttleDelta * 0.45 * dt, 0, 1);
      c.trim = clamp(c.trim + trimDelta * 0.12 * dt, -1, 1);
    }
    const padPrev = {};
    function padEdges(pad) {
      const edge = (i, fn) => {
        const on = pad.buttons[i] && pad.buttons[i].pressed;
        if (on && !padPrev[i]) fn();
        padPrev[i] = on;
      };
      edge(5, () => stepFlaps(1));
      edge(4, () => stepFlaps(-1));
      edge(3, () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]));
      edge(1, () => (fm.controls.parkingBrake = !fm.controls.parkingBrake));
      edge(9, () => openMenu());
    }

    // ---------- Simulation ----------
    const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
    function updateWind(t) {
      const agl = fm.pos[1] - world.groundAt(fm.pos[0], fm.pos[2]).height;
      const k = 0.55 + 0.45 * clamp(agl / 300, 0, 1); // weaker near the ground
      let spd = settings.windKt / KT * k;
      let dir = settings.windDir * DEG;
      let gust = [0, 0, 0];
      if (settings.turbulence) {
        const amp = 0.8 + settings.windKt * 0.06;
        const n = (a, b, c) => Math.sin(t * a + b) * 0.55 + Math.sin(t * c + b * 2.3) * 0.3 + Math.sin(t * 5.3 + b * 4.1) * 0.15;
        gust = [n(0.53, 1, 1.7) * amp, n(0.61, 4, 2.3) * amp * 0.6, n(0.47, 7, 1.9) * amp];
        spd *= 1 + 0.25 * Math.sin(t * 0.31);
      }
      // Wind blows FROM settings.windDir
      wind = [-Math.sin(dir) * spd + gust[0], gust[1], Math.cos(dir) * spd + gust[2]];
      env.wind = wind;
      windDirNow = settings.windDir;
      windKtNow = spd * KT;
    }

    engine.on('update', (dt) => {
      if (msgTimer > 0 && msgTimer < 9000) {
        msgTimer -= dt;
        if (msgTimer <= 0) hideMessage();
      }
      if (paused) return;
      readControls(dt);
      updateWind(engine.time);
      const h = 1 / 240;
      accumulator = Math.min(accumulator + dt, 0.1);
      const wasCrashed = fm.crashed;
      while (accumulator >= h) {
        fm.step(h, env);
        accumulator -= h;
      }
      if (fm.scraping && !fm.crashed && msgTimer <= 0) message('Tail scrape!', 1.2, 'bad');
      if (fm.crashed && !wasCrashed) {
        audio.burst(1.2, 400, 1.0);
        message(`<b>CRASH</b><br>${fm.crashed}<br><small>Press Backspace to restart · Esc for flight setup</small>`, 9999, 'bad');
      }
      if (fm.touchdown && fm.touchdown !== lastTouchdown) {
        lastTouchdown = fm.touchdown;
        const fpm = Math.round(fm.touchdown.vs * 196.85);
        const rating = fpm > -80 ? 'Butter!' : fpm > -200 ? 'Smooth landing' : fpm > -400 ? 'Firm landing' : 'Hard landing';
        const g = world.groundAt(fm.pos[0], fm.pos[2]);
        let extra = g.paved ? '' : g.grass ? ' (on grass)' : '';
        const near = world.nearestAirport(fm.pos[0], fm.pos[2]).airport;
        const [, v] = near.toLocal(fm.pos[0], fm.pos[2]);
        if (Math.abs(v) < near.width) extra += ` · ${Math.abs(v).toFixed(1)} m off centerline`;
        message(`${rating}<br><small>${fpm} ft/min${extra}</small>`, 4);
        audio.burst(0.25, 2200, Math.min(0.8, -fpm / 400));
      }
    });

    // ---------- Camera / visuals ----------
    function lookAt(from, to) {
      const d = vec3.normalize(vec3.sub(to, from));
      camera.orientation = null;
      camera.position = from;
      camera.yaw = Math.atan2(-d[0], -d[2]);
      camera.pitch = Math.asin(clamp(d[1], -1, 1));
    }

    function updateCamera(dt) {
      const p = fm.pos, q = fm.q;
      const fwd = fm.forward, flat = vec3.normalize([fwd[0], 0, fwd[2]]);
      camera.shiftY = 0;
      camera.fov = 60 * DEG;
      camera.near = 0.3;
      visual.setInterior(view === 'cockpit');
      if (view === 'cockpit') {
        const lq = quat.multiply(quat.fromAxisAngle([0, 1, 0], look.yaw), quat.fromAxisAngle([1, 0, 0], look.pitch));
        camera.orientation = quat.multiply(q, lq);
        // tiny engine / ground vibration
        const shake = (fm.onGround ? Math.min(1, fm.instruments(env).gs / 40) * 0.004 : 0) + fm.power * 0.0006;
        const eye = [-0.28 + (Math.random() - 0.5) * shake, 0.62 + (Math.random() - 0.5) * shake, -0.45];
        camera.position = vec3.add(p, quat.rotate(q, eye));
        camera.fov = cockpitFov * DEG;
        camera.near = 0.05;
        camera.shiftY = panelShown() ? panel.height / innerHeight : 0;
      } else if (view === 'chase') {
        const want = vec3.add(p, vec3.add(vec3.scale(flat, -16), [0, 4.5, 0]));
        chasePos = chasePos ? vec3.add(chasePos, vec3.scale(vec3.sub(want, chasePos), 1 - Math.exp(-dt * 4))) : want;
        lookAt(chasePos, vec3.add(p, vec3.add(vec3.scale(fwd, 6), [0, 1, 0])));
      } else if (view === 'orbit') {
        const o = orbit;
        const off = [Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, Math.sin(o.pitch) * o.dist, Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist];
        let from = vec3.add(p, off);
        from[1] = Math.max(from[1], world.groundAt(from[0], from[2]).height + 1);
        lookAt(from, p);
      } else if (view === 'tower') {
        const a = world.nearestAirport(p[0], p[2]).airport;
        const t = a.towerPos || a.toWorld(0, a.apron * (a.width / 2 + 60), a.elev + 8);
        const d = vec3.distance(t, p);
        lookAt(t, p);
        camera.fov = clamp(2 * Math.atan(18 / d), 2 * DEG, 60 * DEG);
      } else if (view === 'flyby') {
        if (!flybyPos || vec3.distance(flybyPos, p) > 450) {
          const v = vec3.length(fm.vel) > 3 ? vec3.normalize(fm.vel) : fwd;
          flybyPos = vec3.add(p, vec3.add(vec3.scale(v, 260), vec3.scale(fm.right, 25)));
          flybyPos[1] = Math.max(flybyPos[1] - 6, world.groundAt(flybyPos[0], flybyPos[2]).height + 2);
        }
        lookAt(flybyPos, p);
        camera.fov = clamp(2 * Math.atan(20 / vec3.distance(flybyPos, p)), 4 * DEG, 60 * DEG);
      }
    }

    function updateScenery() {
      // PAPI: white above the light's angle, red below
      for (const { e, angle } of papis) {
        const dx = camera.position[0] - e.position[0], dz = camera.position[2] - e.position[2];
        const a = Math.atan2(camera.position[1] - e.position[1], Math.hypot(dx, dz)) / DEG;
        const c = a > angle ? [1.6, 1.6, 1.5] : [1.6, 0.05, 0.03];
        e.material.emissive = c;
      }
      // Windsocks point downwind and stand up with wind speed
      const spd = settings.windKt;
      for (const s of socks) {
        const t = engine.time;
        const flutter = settings.windKt > 0 ? Math.sin(t * 3 + s.position[0]) * 0.05 : 0;
        s.rotation = [-(1 - clamp(spd / 15, 0, 1)) * 1.25, -(settings.windDir + 180) * DEG + flutter, 0];
      }
    }

    // ---------- HUD ----------
    const hud = $('hud');
    function updateHud(ins) {
      const c = fm.controls;
      const near = world.nearestAirport(fm.pos[0], fm.pos[2]);
      const gr = world.groundAt(fm.pos[0], fm.pos[2]);
      const ap = near.airport;
      const brg = ((Math.atan2(ap.x - fm.pos[0], -(ap.z - fm.pos[2])) / DEG) + 360) % 360;
      const v = fm.vel;
      const track = Math.hypot(v[0], v[2]) > 1 ? ((Math.atan2(v[0], -v[2]) / DEG) + 360) % 360 : ins.heading;
      const data = {
        ...ins, vSpeeds: FS.C172.vSpeeds, throttle: c.throttle, flap: fm.flap, trim: c.trim, brake: c.brake, parkingBrake: c.parkingBrake,
        paused, mouseYoke, onGround: fm.onGround, track, agl: fm.pos[1] - 1.3 - gr.height, windDir: windDirNow, windKt: windKtNow,
        gps: { id: ap.id, name: ap.name, dist: near.distance / 1852, brg, elev: ap.elev },
      };
      if (panelShown()) panel.draw(data);
      else $('panel').style.display = 'none';
      const fmt = (n) => Math.round(n).toLocaleString();
      hud.style.display = panelShown() ? 'none' : 'block';
      hud.innerHTML =
        `<b>${FS.C172.name}</b> · ${VIEW_NAMES[view]}<br>` +
        `IAS <b>${fmt(ins.ias)}</b> kt &nbsp; ALT <b>${fmt(ins.altitude)}</b> ft &nbsp; VS <b>${ins.vsi > 0 ? '+' : ''}${fmt(ins.vsi)}</b> fpm<br>` +
        `HDG <b>${String(Math.round(ins.heading) % 360).padStart(3, '0')}</b>° &nbsp; THR <b>${Math.round(c.throttle * 100)}</b>% &nbsp; FLAPS <b>${Math.round(fm.flap * 30)}</b>° &nbsp; RPM <b>${fmt(ins.rpm)}</b><br>` +
        `${ap.id} ${(near.distance / 1852).toFixed(1)} NM brg ${String(Math.round(brg)).padStart(3, '0')}°` +
        (ins.stallWarning ? ' &nbsp; <span class="warn">STALL</span>' : '') + (c.parkingBrake ? ' &nbsp; <span class="amber">PARK BRAKE</span>' : '');
      if (showMap) drawMap();
      audio.update({ rpm: fm.rpm, power: fm.power, ias: ins.ias, gs: ins.gs, onGround: fm.onGround, stall: ins.stallWarning && !fm.onGround, crashed: !!fm.crashed, inside: view === 'cockpit' ? 1 : 0.6 });
    }

    // ---------- Map ----------
    const mapImg = document.createElement('canvas');
    (function renderMapImage() {
      const S = 400, N = Math.round(Math.sqrt(world.heights.length));
      mapImg.width = mapImg.height = S;
      const g = mapImg.getContext('2d'), img = g.createImageData(S, S);
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const i = Math.floor((y / S) * (N - 1)), j = Math.floor((x / S) * (N - 1)), k = i * N + j;
          const h = world.heights[k], o = (y * S + x) * 4;
          let c = h < 0 ? [0.12, 0.3, 0.48] : [world.colors[k * 3], world.colors[k * 3 + 1], world.colors[k * 3 + 2]];
          if (h > 0) {
            const shade = 0.75 + 0.25 * clamp((h - world.heights[Math.max(0, k - N - 1)]) / 30 + 0.5, 0, 1.4);
            c = c.map((v) => v * shade);
          }
          img.data[o] = c[0] * 255; img.data[o + 1] = c[1] * 255; img.data[o + 2] = c[2] * 255; img.data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    })();
    function drawMap() {
      const m = $('map'), g = m.getContext('2d'), S = m.width;
      const toMap = (x, z) => [((x + 10000) / 20000) * S, ((z + 10000) / 20000) * S];
      g.drawImage(mapImg, 0, 0, S, S);
      g.font = 'bold 12px sans-serif';
      for (const a of FS.AIRPORTS) {
        const e0 = a.toWorld(-a.length / 2, 0), e1 = a.toWorld(a.length / 2, 0);
        const p0 = toMap(e0[0], e0[2]), p1 = toMap(e1[0], e1[2]);
        g.strokeStyle = '#fff';
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.stroke();
        g.strokeStyle = '#d0f';
        g.lineWidth = 2;
        g.beginPath(); g.arc((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 9, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#fff';
        g.strokeStyle = '#000';
        g.lineWidth = 3;
        const label = `${a.id} ${Math.round(a.elev * FT)}ft`;
        g.strokeText(label, (p0[0] + p1[0]) / 2 + 12, (p0[1] + p1[1]) / 2 - 8);
        g.fillText(label, (p0[0] + p1[0]) / 2 + 12, (p0[1] + p1[1]) / 2 - 8);
      }
      const [px, py] = toMap(fm.pos[0], fm.pos[2]);
      const hdg = fm.instruments(env).heading * DEG;
      g.save();
      g.translate(px, py);
      g.rotate(hdg);
      g.fillStyle = '#ff0';
      g.strokeStyle = '#000';
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
      g.restore();
      g.fillStyle = '#fff';
      g.font = '11px sans-serif';
      g.fillText('N ↑   10 km', 8, S - 10);
      g.fillRect(70, S - 14, S / 2, 2);
    }

    engine.on('lateUpdate', (dt) => {
      visual.update(fm);
      updateCamera(dt);
      updateScenery();
      updateHud(fm.instruments(env));
      $('fps').textContent = engine.fps + ' fps';
    });

    applyEnvironment();
    startFlight();
    openMenu();
    $('loading').style.display = 'none';
    engine.start();
    window.sim = { engine, fm, world, settings }; // handy for the console
  }

  // Let the loading text paint before the (blocking) island generation.
  window.addEventListener('load', () => setTimeout(init, 30));
})();
