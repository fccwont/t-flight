# T-Flight 3D — module contract

Goal: an X-Plane 12–style flight simulator (Cessna 172SP) in the browser, built on Three.js r187
(vendored in `vendor/three`). Three parts are built in parallel by different people, so **stick to these
interfaces exactly**; if you need something from another part, note it in your report instead of
editing their folder.

| Folder | Owner | What |
|---|---|---|
| `sim/world/` | World | terrain, water, sky, sun, clouds, time of day, airports, navaids, scenery, night lights |
| `sim/aircraft/` | Aircraft | exterior model, animated parts, lights, 3D clickable virtual cockpit |
| `sim/systems/` + `flight/fdm.js` | Systems | C172SP systems, engine, fuel, electrics, radios/nav receivers, KAP140 autopilot |
| `sim/main.js`, `sim/ui/`, `flight.html` | Integrator | renderer, loop, input, cameras, menus, map, sound |

## Basics

- Page `flight.html` loads classic scripts `engine/math.js` (gives `TE.vec3`, `TE.quat`) and
  `flight/fdm.js` (gives `FS.FlightModel`, `FS.C172`, `FS.airDensity`), then ES modules with this import map:
  ```html
  <script type="importmap">{ "imports": { "three": "./vendor/three/build/three.module.js",
                                          "three/addons/": "./vendor/three/jsm/" } }</script>
  ```
  Module paths inside `sim/` are relative (`../world/World.js` etc).
- The page is served over HTTP (`node serve.js` → http://localhost:8080/flight.html). `file://` is not supported.
- **Units:** meters, seconds, kg internally. Angles in radians internally, degrees in UI/state where stated.
- **World frame:** Y up, **north = −Z, east = +X**. Heading 0° = north, 90° = east. Sea level = y 0.
- **Aircraft body frame** (same as `flight/fdm.js`): nose = −Z, up = +Y, right wing = +X, origin = CG.
  `fm.pos` (world, m), `fm.q` (quaternion [x,y,z,w], body→world), `fm.vel` (world m/s), `fm.w` (body rad/s).
  Gear contact points: tires bottom at body y = −1.32 (nose z = −1.55, mains x = ±1.25, z = +0.42).
  Pilot eye ≈ (−0.28, 0.62, −0.45) body.
- Renderer: `THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true })`,
  `outputColorSpace = SRGBColorSpace`, `toneMapping = ACESFilmicToneMapping`, `shadowMap.enabled = true`
  (PCFSoftShadowMap). Camera: `PerspectiveCamera`, near 0.05, far 120000. Created by the integrator.
- Assets: `assets/textures/<name>_{diff,nor,rough}.jpg` for name in
  `grass, grass_aerial, forest, rock, sand, snow, asphalt, concrete, dirt` (2k, CC0 Poly Haven),
  `assets/textures/waternormals.jpg`, `assets/hdri/{day,clear,morning,sunset,overcast}.hdr` (2k pure skies).
  Optional: `assets/models/c172.glb` (user may drop in a Sketchfab model; must work without it).
- Quality setting `quality: 'low' | 'medium' | 'high'` is passed to World and Aircraft constructors.
  `low` must run in software rendering (headless SwiftShader screenshots): smaller textures/shadow maps,
  fewer instances, no expensive passes.
- Screenshot / console check tool (works headless, no GPU): `node tools/shot.js "<page?query>" out.png [virtualMs] [w] [h]`.
  Put screenshots in `_shots/`. Always check for console errors.

## World (`sim/world/World.js`)

```js
import { World } from './world/World.js';
const world = new World({ renderer, scene, camera, quality });
await world.init((fraction, text) => {});         // builds everything; progress callback
world.update(dt, camera, focus /* THREE.Vector3 aircraft pos */);   // every frame before render
world.setEnvironment({ time: 13.5 /* local hours 0–24 */, clouds: 'clear'|'few'|'scattered'|'broken'|'overcast',
                       cloudBase: 1500 /* m MSL */, visibility: 30000 /* m */, rain: 0 /* 0–1 */,
                       windDir: 270 /* deg, FROM */, windKt: 8 });
world.groundAt(x, z)  // → { height, surface: 'asphalt'|'concrete'|'grass'|'dirt'|'water', water: bool, grass: bool, paved: bool }
world.terrainHeight(x, z)
world.setupMaterial(material)  // call for every lit material (needed if the world uses CSM shadows); no-op otherwise
world.sunDirection             // THREE.Vector3 (unit, toward the sun)
world.isNight                  // bool
world.bounds                   // { minX, maxX, minZ, maxZ }
world.mapCanvas()              // HTMLCanvasElement top-down map (north up) covering world.bounds
world.airports  // [{ id, name, x, z, elev, towerPos: [x,y,z],
                //    runways: [{ heading /*deg, from ends[0] threshold*/, length, width, ends: ['36','18'],
                //                surface: 'asphalt'|'grass', cx, cz /*center*/ }] }]
world.runwayStart(airport, runwayIndex, end /*0|1*/, back = 20)  // → { pos: [x, y, z] on the surface, heading }
world.nearestAirport(x, z)     // → { airport, distance }
world.navaids  // [{ type: 'VOR'|'VORDME'|'NDB'|'ILS'|'DME', id, name, freq /*MHz; NDB in kHz*/, x, z, elev,
               //    range /*m*/, course /*ILS: final approach course deg true*/, gsAngle /*ILS deg, 3*/,
               //    threshold: [x, y, z] /*ILS*/, airport /*id or null*/ }]
```
`groundAt` must match the rendered surface under the aircraft to a few cm (the wheels roll on it):
compute heights on a fixed global fine grid with a fixed triangulation and make sure the finest terrain LOD
shown near the focus uses that same grid; runways/taxiways/aprons are flat at their elevation.
Magnetic variation = 0 everywhere.

## Systems (`sim/systems/Systems.js`)

```js
import { Systems } from './systems/Systems.js';
const sys = new Systems(fm, world /* uses world.navaids, world.groundAt */);
sys.reset('cold' | 'ready' | 'air');   // cold & dark, engine running on ground, in flight (cruise config)
sys.update(dt, env);   // env = { wind:[x,y,z], groundAt }. Called each frame BEFORE fm.step(); sets engine power on fm,
                       // runs the autopilot (writes fm.controls.pitch/roll/trim on top of pilot input when engaged)
sys.readouts(env);     // → all instrument values (see below), called each frame for gauges/HUD
sys.state;             // switch positions & settable values, plain object, paths below
sys.set(path, value); sys.toggle(path); sys.adjust(path, delta);  // e.g. sys.set('electrical.battery', true)
sys.press(button);     // momentary buttons, e.g. 'ap.AP', 'ap.HDG', 'ap.NAV', 'ap.APR', 'ap.REV', 'ap.ALT', 'ap.UP', 'ap.DN',
                       // 'ap.ARM', 'ap.BARO', 'com1.swap', 'nav1.swap', 'com2.swap', 'nav2.swap', 'adf.swap', 'xpdr.ident'
```
State paths (UI and cockpit use these names):
```
electrical.battery  electrical.alternator  electrical.avionics            (bool)
engine.magnetos      0 OFF, 1 R, 2 L, 3 BOTH, 4 START (spring-loaded back to 3 when released)
engine.mixture       0..1 (0 = idle cutoff, 1 = full rich)
engine.throttle      0..1   (mirrors fm.controls.throttle)
engine.fuelPump      bool
fuel.selector        'LEFT' | 'BOTH' | 'RIGHT'      fuel.shutoff  bool (true = valve open)
lights.beacon lights.landing lights.taxi lights.nav lights.strobe   (bool)    lights.panel 0..1
pitotHeat            bool
com1.active com1.standby com2.*  (MHz numbers, 118.000–136.975)
nav1.active nav1.standby nav1.obs (deg)   nav2.*                     adf.active adf.standby (kHz) adf.card (deg)
xpdr.code ('1200')   xpdr.mode ('OFF'|'SBY'|'ON'|'ALT')
ap.hdgBug (deg)  ap.altTarget (ft)  ap.vsTarget (fpm)               altimeter.baro (inHg, 29.92)
dg.offset (deg, heading indicator drift/set)   clock.running bool
```
`sys.readouts(env)` returns (at least):
```
ias tas gs altitude (ft, with baro setting) agl vsi pitch bank heading (DG heading) track turnRate slip alpha gload
stallWarning  rpm  map (inHg)  fuelFlow (gph)  egt  cht  oilTemp (°F)  oilPress (psi)  fuelLeft fuelRight (gal)
volts amps  suction (inHg)  engineRunning  starterEngaged
nav1: { freq, ident, valid, cdi (-1..1 full scale), toFrom ('TO'|'FROM'|'OFF'), isLoc, gs (-1..1), gsValid, dme (nm|null), radial }
nav2: { ... same }      adf: { valid, bearing (relative deg) }    gps: { id, dist (nm), brg, ete }
ap: { on, lateral: 'ROL'|'HDG'|'NAV'|'APR'|'REV', vertical: 'VS'|'ALT'|'GS', armed: [..], altTarget, vsTarget, display: '...' }
annunciators: { lowVolts, oilPress, lowFuelL, lowFuelR, vacuum, pitotHeat }   markers: { outer, middle, inner }
```
Hooks into `flight/fdm.js` (Systems owns this file; keep `flight-classic.html` working, i.e. behave exactly
as before when systems are not used):
`fm.enginePower` (0..1 shaft power fraction; `undefined` → old behaviour from throttle), `fm.engineRunning`,
`fm.starterTorque`, `fm.flapMotor` (bool, flaps only move when powered; default true).

## Aircraft (`sim/aircraft/Aircraft.js`)

```js
import { Aircraft } from './aircraft/Aircraft.js';
const ac = new Aircraft({ renderer, scene, world, systems: sys, fm, quality });
await ac.load((fraction, text) => {});  // tries assets/models/c172.glb for the exterior, otherwise a detailed procedural model
ac.root                       // THREE.Group placed in the scene (position/quaternion set in update)
ac.update(dt, readouts);      // pose from fm.pos/fm.q, control surfaces (fm.surf.*), flaps (fm.flap), prop (fm.rpm, fm.propAngle),
                              // wheels/struts (fm.gearState[i].compression), lights (sys.state.lights), cockpit gauges
ac.eye                        // THREE.Vector3 pilot eye, body coords
ac.setInterior(inside)        // inside view: show cockpit interior, hide parts that would block the view
ac.pointer(type, raycaster, event)  // type: 'move'|'down'|'up'|'wheel'; raycaster set from the camera & mouse.
                              // returns { consumed: bool, cursor: css cursor, label: tooltip text or '' }
                              // clicking/dragging/scrolling 3D cockpit controls calls sys.set/toggle/adjust/press
                              // and sets fm.controls (throttle, flaps lever, trim wheel, parking brake, fuel selector...)
```

## Integrator (`sim/main.js`, `sim/ui/`)
Owns the loop: input → `sys.update` → `fm.step` ×N at 240 Hz → `ac.update` → camera → `world.update` → render.
URL params for testing: `flight.html?auto=1&start=<index>&view=cockpit|chase|orbit|tower|flyby&time=<h>&clouds=<preset>&quality=low|medium|high&state=cold|ready|air`.

## Damage & crash physics (added)
Physics (`flight/fdm.js`, physics owner) exposes, every step:
```js
fm.damage = {
  noseGear, leftGear, rightGear: 'ok' | 'damaged' | 'collapsed',
  prop: 'ok' | 'bent',            engine: 'ok' | 'seized' | 'fire',
  leftWingOuter, leftWingInner, rightWingOuter, rightWingInner,   // 'ok' | 'damaged' | 'detached'
  hstab, vstab,                    // 'ok' | 'damaged' | 'detached'
  fuselage: 1.0,                   // structural health 1..0
  destroyed: false,                // airframe destroyed (still simulated as a rigid body until it stops)
};
fm.events = [];   // appended during step(), consumed + cleared by main each frame:
                  // { type: 'touchdown'|'impact'|'gearCollapse'|'propStrike'|'partDetached'|'scrape'|'splash'|'bounce',
                  //   part, pos: [x,y,z] world, vel: [x,y,z] world (of the part / contact point), severity 0..1, time }
fm.contacts = []; // rebuilt every step: active ground contacts
                  // { pos: [x,y,z], kind: 'tire'|'metal'|'water', slip: m/s sliding speed, load: N, surface }
fm.crashed        // string reason, set when destroyed (or ditched) — sim keeps running physically; main shows the report
fm.atRest         // true once the wreck has come to rest
```
Visuals (`sim/aircraft/`, aircraft owner) read `fm.damage`, `fm.events` (before main clears them — Aircraft.update runs first),
`fm.contacts`, and spawn debris / particles / skid marks. Main clears `fm.events` after `ac.update`.
`fm.reset()` must restore everything to 'ok'.

## Learjet 35A (second aircraft) — binding interface for the parallel build
Source model: `_shots/lj35src/scene.gltf` (+scene.bin, textures/) — Sketchfab "Bombardier Learjet 35A" by mudkipz321, CC-BY-4.0
(credit required; license in `assets/models/learjet35a-LICENSE.txt`). Model space: Y up, **nose −X**, wings along ±Z (span ±6.0 m),
tires touch at y ≈ 1.30, length x −12.59…3.01, near real scale (real: span 12.04 m, length 14.83 m). 1081 nodes, 554 meshes,
one 20.8 s showcase animation: gear doors open 0–2 s, main/nose gear retract 3–7 s (gear DOWN at t=0, UP+doors closed ≈ 10.5 s),
flaps ("Flap L/R Pivot") deploy 0–3 s (0→42.5°) and retract 17–20 s, cabin door ("Lower Door Pivot", "Bottom Door Arm …") opens
13.8–17.5 s, "Rudder Pivot", "Tail Aileron L/R" (= elevators) and "Fan Blades L/R" / "Internal Blades" / "Engine Shaft L/R" move too.
Packed: `assets/models/learjet35a.glb` (153 MB, textures still 4K — the aircraft owner must produce an optimized
`assets/models/learjet35a_opt.glb` with ≤2K textures, e.g. extend `tools/pack_glb.py` with PIL resizing; Pillow is installed).
**Correction (verified from the clip, final integration):** the clip is a *landing* sequence — at t = 0 the gear is UP (doors
closed); doors open 0–2.5 s, gear extends 2.1–7.1 s, doors closed by 9.9 s, main struts squat 10.0–10.42 s (0.143 m), nose
11.0–11.4 s (0.103 m); extended unloaded tyre bottoms at model y 0.780 (mains) / 0.838 (nose), not 1.30. Published as
`FS.LJ35.modelAnim`. Built by `node sim/aircraft/jet/build/build_lj35.mjs` → `learjet35a_opt.glb` (12 MB, ≈ 412 K tris, ≤ 2K
textures, **rear passenger cabin interior removed** per the user: seats, couch, tables, carpet, fabric, cabin lights/AC, door
cushions/panel; exterior + cockpit shell kept). `FS.LJ35.modelToBody = { rotY: −π/2, scale: 1, offset: [0, −2.2, 5.0] }`.

**Selection**: `settings.aircraft = 'c172' | 'lj35'` (main.js). Page loads `flight/lj35.js` (classic script, after fdm.js) → `FS.LJ35`.
```js
const fm  = new FS.FlightModel(aircraft === 'lj35' ? FS.LJ35 : FS.C172);       // same class, spec-driven
const sys = aircraft === 'lj35' ? new JetSystems(fm, world) : new Systems(fm, world);   // sim/systems/jet/JetSystems.js
const ac  = aircraft === 'lj35' ? new JetAircraft({ renderer, scene, world, systems: sys, fm, quality })
                                : new Aircraft({ ... });                         // sim/aircraft/jet/JetAircraft.js
// JetAircraft implements the Aircraft API: load(progress), root, eye, update(dt, readouts), setInterior(inside), pointer(type, raycaster, e),
// guide(prefix) (checklist highlight → world pos), resetDamage(), effects. It contains its own cockpit (no separate ModelCockpit in main).
```
**FDM (flight/fdm.js + flight/lj35.js)** — everything spec-driven; C172 behaviour and tests stay unchanged.
- `spec.jet = true`, `spec.engines = [{ pos: [x,y,z] body, maxThrust: N }, …]` (2× TFE731-2, 15.6 kN each). No propeller/P-factor/swirl.
  Thrust per engine comes from systems: `fm.jetThrust = [N, N]` (negative = reverse thrust), applied along −Z at each engine pos
  (asymmetric thrust → yaw). `fm.engineRunning` still = any engine running (used by HUD/sound).
- Retractable gear: `fm.controls.gear` (1 = handle DOWN, 0 = UP). `fm.gearPos` 0 (up) … 1 (down) moves over `spec.gearTransit`
  (≈ 7 s) only while `fm.hydraulics !== false`; retraction inhibited on the ground (weight on wheels). Wheels only make contact when
  gearPos > 0.98; partially extended gear collapses on contact; gear drag ∝ gearPos. Gear-up landing = belly slide (hull contacts).
- `fm.controls.speedbrake` 0…1 → `fm.speedbrakePos` (rate-limited), drag + wing lift dump. `spec.flapNotches = [0, 0.2, 0.5, 1]`
  (0/8/20/40°), `spec.flapMaxDeg = 40`. `fm.flap` as before. `spec.vSpeeds = { vs0, vs, vref, vr, v2, vmo, mmo }`.
- `spec.parts`, `spec.hull`, `spec.floats`, `spec.gear` (nose + 2 mains, body coords), `spec.pilotEye` defined for the Learjet.
- Body frame for the Learjet = same convention (nose −Z, right +X, up +Y, origin = CG). The model→body transform used by the
  visuals must match spec geometry (gear contact points, eye, parts): physics owner publishes `FS.LJ35.modelToBody =
  { rotY: -Math.PI / 2, scale: 1, offset: [x, y, z] }` meaning body = offset + RotY(rotY)·scale·model (so model −X → body −Z,
  model +Z → body −X); pick offset so the CG is at the origin (≈ 30% MAC) and tires sit at body y = spec gear contact y.
**JetSystems (sim/systems/jet/)** — same API as Systems (state, set/toggle/adjust/press/release, reset('cold'|'ready'|'air'),
update(dt, env), readouts(env), avionicsPowered, powered). Reuse `../autopilot.js` (KAP140, so the existing KAP140 cockpit unit and
autopilot window work) and `../radios.js`. State paths:
`electrical.battery, electrical.gen1, electrical.gen2, electrical.avionics`, `engine1.fuel / engine2.fuel` (thrust lever cutoff:
bool), `engine1.ign / engine2.ign`, press `'engine1.start' / 'engine2.start'` (automatic start sequence), `engine.throttle`
(both levers, mirrors fm.controls.throttle), `engine.reverse` (0/1), `fuel.crossfeed`, `lights.*`, `pitotHeat`, `gear.handle`
('UP'|'DOWN', mirrors fm.controls.gear), `com1/com2/nav1/nav2/adf/xpdr/ap/altimeter/dg/clock` exactly as Systems.
Readouts: all C172 readout fields that make sense (ias, tas, gs, altitude, agl, vsi, pitch, bank, heading, track, turnRate, slip,
alpha, gload, stallWarning, truePitch, trueBank, trueHeading, volts, amps, nav1, nav2, adf, gps, ap, annunciators, markers,
engineRunning, starterEngaged, suction (=5 when powered), raw, fuelLeft, fuelRight (lbs/6.7 → gal ok)), plus
`mach, n1: [%, %], n2: [%, %], itt: [°C, °C], fuelFlowPph: [pph, pph], oilPress: [psi, psi], fuelTotalLbs, gear: { pos, handle,
green: [nose, left, right], unsafe }, speedbrake, reverse`. `rpm` = average N1 % × 27 (so the C172 tach slot shows something sane).
**Keys (main.js)**: jet only — `G` gear toggle, trim nose-up `T` / nose-down `Y` (G is the gear), `N` speedbrake toggle,
`Shift+F` (hold, throttle idle) = reverse thrust, `Shift+E` start engines sequence is NOT provided (cockpit start buttons).

### Learjet 35A — integrator side (main.js, sim/ui/, flight.html) — what the other parts can rely on
- **Selection / reload**: `settings.aircraft` (`localStorage['tflight.settings2']`, default `'c172'`; URL override `?aircraft=lj35`).
  Flight configuration → "Uçak" has two cards (`#fc-aircraft .acard[data-ac]`). Picking the other aircraft (or another graphics
  quality) and pressing "Uçuşa Başla" saves the settings, sets `sessionStorage['tflight.autofly'] = '1'`, reloads (settings-override
  URL params stripped) and starts that flight automatically after loading. `flight.html` loads `flight/lj35.js` right after
  `flight/fdm.js` with `data-optional` (a missing file is not reported on the loading screen).
- **Loading**: `FS.LJ35` must exist, then `await Promise.all([import('./systems/jet/JetSystems.js'), import('./aircraft/jet/JetAircraft.js')])`,
  `new FS.FlightModel(FS.LJ35)`, `new JetSystems(fm, world)`, `new JetAircraft({ renderer, scene, world, systems, fm, quality })`,
  `await ac.load(progress)`. Any exception → `console.error`, `scene.remove(ac.root)`, optional `ac.dispose?.()`, and the Cessna is
  loaded instead (notice on the home card / flight config; `settings.aircraft` falls back to `'c172'`). No `ModelCockpit` for the jet:
  main uses `ac.pointer(type, raycaster, e)` and `ac.guide(prefix)` (`guide(null)` every frame = hide the highlight; returns a
  THREE.Vector3 world position or null), `ac.setInterior(inside)`, `ac.eye`, `ac.update(dt, readouts)`, `ac.resetDamage?.()`.
- **Spec fields main reads** (`fm.spec` = `FS.LJ35`): `jet`, `restHeight` (spawn CG height on the ground; else `−min(gear y) − 0.04`),
  `gear[].pos`, `flapNotches`, `flapMaxDeg`, `vSpeeds.{vr, vref, vmo, mmo}`, `startTrim.takeoff` (ground starts), `mass`.
- **Flight starts** (jet): ground (ramp / runway ≥ 1500 m): `fm.controls.gear = 1`, `fm.reset(...)`, `sys.reset(state)`, trim
  `startTrim.takeoff`. Air starts: `sys.reset('air')`, `fm.reset(...)`, gear handle set (`fm.controls.gear` + `sys.set('gear.handle')`),
  `fm.gearPos` snapped (1 approach / 0 cruise), `fm.speedbrakePos = 0`, then `trimAirStart()` (sim/ui/autopilot.js) solves pitch
  attitude, `fm.controls.trim` and the thrust lever (via `sys.set('engine.throttle')` + `sys.update(0.25)` ×32 per trial with fm
  held still; fuel restored with `sys.set('fuel.totalLbs')`) so the jet starts stabilised: ILS 5 NM flaps 20 and 3 NM final flaps 40
  at Vref+10 on the 3° path, cruise FL250 / 280 KIAS clean. Uses `fm.step`, `fm.vel`, `fm.w[0]`, `fm.jetThrust`, `fm.massDelta`.
- **Controls main writes** (jet): `fm.controls.gear` (1/0) **and** `sys.set('gear.handle', 'DOWN'|'UP')` together; `fm.controls.speedbrake`
  0/1 (no systems path); `sys.set('engine.throttle', x)`; `sys.set('engine.reverse', 0..1)` = reverse lever. Keys: `G` gear (refused
  on the ground), `T`/`Home` nose-up, `Y`/`End` nose-down, `N` speedbrake 0↔1, `[`/`]` flap notches (0/8/20/40°), `Shift+F` held =
  reverse: ground only, throttle 0, reverse lever ramps 0.05 → 1 (0.6/s) while held (JetSystems deploys at idle and uses
  max(reverse lever, throttle) as reverse power); release → reverse 0, throttle 0.
- **Cockpit view** (jet): default look pitch = `ac.viewPitch` (−12°; the jet panel sits 15–38° below the eye), also on
  Shift+Home and every flight start (unless `?lpitch=`).
- **Readouts main uses** (jet): `ias, gs, mach, altitude, vsi, heading, agl (ft), n1[2], n2[2], itt[2], fuelTotalLbs, speedbrake,
  reverse, gear.{pos, green[3], handle}, gearHorn, overspeed, stickShaker, stallWarning, starterEngaged, engineRunning,
  engines[i].{running, startFail}, powered, ap, gps`. `fm.gearPos` is read for the HUD (AŞAĞI / YUKARI / HAREKETTE).
- **Start positions** (jet): only airports with a paved runway ≥ 1500 m; runway / ILS starts on such runways only; "3 NM final" on the
  first such runway (`start.ri`); air start FL250 / 280 KIAS. Approach assistant (`approachProfile(spec)` in sim/ui/autopilot.js):
  160 kt clean → 160 kt flaps 8 within 10 NM → glidepath: gear down, flaps 20, 140 kt → inside 3.2 NM flaps 40, Vref+5; speedbrake
  only before the glidepath (> target + 15 kt); sink-rate flare from 30 ft; rollout: speedbrake (lift dump), reverse lever 0.7 above
  60 kt, brakes 0.65 below 120 kt. The autopilot window lists only runways the jet can use.
- **Checklist guide ids** (Learjet checklist in `sim/ui/checklist.js`, exported `JET_GUIDES`). `JetAircraft.guide(prefix)` must find a hit
  zone whose `guide` id equals the prefix **or** whose label starts with it (same rule as `modelCockpit.js`):
  `'Battery'` (electrical.battery), `'Gen 1'`, `'Gen 2'`, `'Avionics'`, `'Fuel cutoff 1'`, `'Fuel cutoff 2'` (engineN.fuel; true = lever
  out of cutoff / IDLE), `'Engine 1 start'`, `'Engine 2 start'` (press engineN.start), `'Thrust levers'`, `'Gear lever'`, `'Flaps'`,
  `'Speedbrake'`, `'Parking brake'`, `'Elevator trim'`, `'Beacon'`, `'Nav lights'`, `'Strobe'`, `'Landing lights'`, `'Taxi light'`,
  `'Pitot heat'`, `'Crossfeed'`, `'Altimeter setting'`, `'Transponder mode'`. Missing ones simply get no highlight.
  Fallbacks (`JET_GUIDE_ALIASES`, for the jet panel that reuses the C172 switches) are tried in turn — the checklist guide string is
  `'Battery|BAT'`, `'Gen 1|GEN'`, `'Gen 2|GEN'`, `'Avionics|Avionics BUS 1'`, `'Fuel cutoff 1|Fuel cutoff'`, `'Engine 1 start|Start 1'`,
  `'Engine 2 start|Start 2'`, `'Thrust levers|Throttle'`, `'Gear lever|Gear'`, `'Beacon|BEACON'`, `'Nav lights|NAV O'`, `'Strobe|STROBE'`,
  `'Landing lights|LAND O'`, `'Taxi light|TAXI O'`, `'Pitot heat|PITOT'`, `'Elevator trim|Trim'`; main calls `ac.guide(id)` for each until one
  returns a position (so either naming works; C172 ids never contain `|`).
  Check in the browser: `flight.html?aircraft=lj35&pickcheck` logs which hit zone each id resolves to.
- **Sound** (`new Sound({ jet: true })`): `sound.update({ n1, n2, reverse, starter, running, ias, gs, onGround, stall, flapsMoving,
  gearPos, gearWarn, overspeed, inside, crashed })` — per-engine turbine whine (N2) / fan tone (N1) / roar, starter spool-up, reverser
  roar, hydraulic gear motor + lock thump, gear horn (`r.gearHorn`), overspeed clacker (`r.overspeed`), stick shaker (`r.stickShaker`
  in the air). `sound.impact / splash / setScrape / burst / click / thump` shared.
