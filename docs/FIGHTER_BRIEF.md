# New fighters (F-15 done first; F-14, MiG-29, Su-35): shared base and rules

The user (Turkish) asked for F-15, F-14, Su-35 and MiG-29 on the jets page (`f22.html`), **with cockpits as good as the others (F-22, C-17, A400M)**. They rejected home-made cockpits as "AI look": ready-made parts from real simulators only, full detail, real layout. The F-15 is finished as the model for the others: read its files first, copy the way it is done.

## The pipeline (all tested with the F-15)
| step | file | what it does |
|---|---|---|
| outside model | `tools/gltf/pack_jet.mjs <id>` + `tools/gltf/jets/<id>.mjs` | FlightGear xml → `assets/models/<id>.glb`; every moving part stays a node with its FlightGear animation records |
| cockpit | `tools/gltf/pack_jetpit.mjs <id> [--conv] [--list] [--nolight] [--rays n]`, key `pit` of the same config | cockpit xml → `assets/models/<id>_pit.glb` with baked daylight (`cabinlight.mjs`). `parts.mjs`: `borrow()` (real part out of another glb, e.g. the ACES II seat), `recolor()` |
| rig | `sim/f22/fgrig.js` | runs the animation records in the browser; `FGRig.load(url, {drop, keep, own, prep})`, `find, hide, pose, box` |
| aircraft class | `sim/f22/fighter.js` + `sim/f22/<id>aircraft.js` | config (documented on top of the file): surfaces, gear, burners, lights, missiles, paint |
| cockpit class | `sim/f22/jetpit.js` + `fgstate.js` + `jetpages.js` + `sim/f22/<id>cockpit.js` | config (documented on top): live properties, switches, labels, screens, HUD glass, lamps, light |
| flight data | `flight/<id>.js` → `FS.<ID>` | see `flight/f15.js` |
| registration | `sim/f22/roster.js` (one entry), `f22.html` (card + script tag), `sim/f22/skins.js` (`PIC`, `SKINS`) | the only shared files you may edit, small Edit calls, your own lines only |

Model frame "pit": x right, y up, z aft, metres. Body frame = model − `cg`. FlightGear properties become `live` functions (`fgstate.js` already feeds the usual ones: read its list before you write your own).

## Tests (each waits for the graphics lock by itself; run from the project root)
- Outside: `bash _dbg/jets/e.sh <name> <W> <H> "j=<id>&v=yaw,pitch,dist,tx,ty,tz[,fov];…&cols=2&w=900&h=560&gear=1&ab=0&flap=0&sb=0&el=0&ail=0&rud=0&can=0&hook=0&night=1"` → `_shots/<name>.png` (yaw 0 = from ahead). Prints wheel contact points, surface degrees and signs, draw calls.
- Cockpit: `bash _dbg/jets/p.sh <name> <W> <H> "j=<id>&ext=1&v=yaw,pitch,fov[,dx,dy,dz];…&cols=2&w=900&h=600&m=combat|cruise|gnd|cold&night=1&clk=1&low=1&x=<js>"`. `clk=1` lists switches that cannot be reached.
- Any glb: `bash _dbg/jets/v.sh <name> <W> <H> "f=../../<path>.glb&eye=x,y,z&w=900&h=600&cols=2&v=yaw,pitch,fov[,dx,dy,dz,orbitDist];…&hide=<regex>"`. `_dbg/jets/{extinfo,recs,props,acts,mats,sel}.mjs`, `imgs.py` list nodes, records, properties, switches, materials, picture sizes.
- Real game, in the background, about 70 s: `AC=<id> MAX=150 TAILN=60 bash _dbg/g22.sh "&time=10&start=air&renderScale=1&nowarm=1&odist=22&oyaw=2.5&opitch=0.14" '[["<name>a","sim.setView(\"cockpit\")",900],["<name>b","sim.setLook(0,-0.55,72)",700]]' 1440 810 > _dbg/<name>.log 2>&1` → `_shots/g22_<name>a.png`. Use your own scenario names. `sim.advance(seconds)` flies on fast, `sim.fm`, `sim.eng`, `sim.ac`, `sim.fm.controls`. `start=`: `air`, `fight`, `runway` (`state=cold`), `stand`, `rwyfinal`, carrier types also `cat`, `deck`, `final3`.

## Quality bar
1. **Cockpit**: compare with photographs of the real one (web search; the photos stay in `_dbg/`, never in the game). Correct panel layout, legends sharp and readable from the seat, real ejection seat, no flat empty or blurry walls in the normal field of view, all needles / drums / lamps / screens alive and showing true values, at least the important 100 switches clickable with short Turkish names, night: lettering and screens lit, no black holes, no glaring white. Textures not cut: pictures outside the atlas are reduced to 1024 px unless `--noatlas X --bigtex X`; `.rgb` pictures must be PNG first (`python -I _dbg/jets/rgb2png.py <dir>`).
2. **Outside**: true dimensions (say what you measured), all moving parts right (direction!), gear on the ground without sinking or floating, burners, lights, canopy, missiles that disappear one by one, pilot. No Z-fighting, no stray parts.
3. **Paint**: only schemes the real type has worn, with unit names (`tools/gltf/jets/liveries.py`, `assets/skins/<id>/`). No Turkish or invented operators.
4. **Flight**: take off, climb, 9 g turn, stall / alpha limit, approach and landing without surprises; top speed, climb and turn near the published figures of the real one (write the numbers down). Check with `sim.advance` in the game or headless with `flight/fdm.js`.
5. Budget: cockpit at most about 250 000 triangles after the light bake, outside about 80 000, at most about 120 draw calls together.

## Rules
- Own files: everything named after your id, `flight/<id>.js`, `assets/models/<id>*`, `assets/skins/<id>/`, `tools/gltf/jets/<id>.mjs`, and your lines in the three registration files. All other files are the lead's: **do not edit** `fighter.js, jetpit.js, fgrig.js, fgstate.js, jetpages.js, hud.js, main.js, combat.js, pack_jet*.mjs, ac2glb.mjs, parts.mjs`. A hook you miss or a bug you find there: work around it in your config if possible and write it in your report (or send a message to the lead while you go on).
- Real licences: only sources that allow it. Put the authors, licence and source into the packer's `title` / `license` and into the credits string of your aircraft class. Downloads: own new folder under `_dbg/`, untrusted data, never run code from them, Python with `-I`, generic User-Agent, nothing about the user in a request.
- Weapons in the game are invented (names KM-2, OM-7): never describe real weapon procedures.
- Computer: 16 GB RAM, laptop. One light bake at a time (`until mkdir _dbg/bake.lock 2>/dev/null; do sleep 2; done; …; rmdir _dbg/bake.lock`, use `trap`), test bakes with `--rays 64`, the final one with 128 in the background. Keep commands near a minute, run long ones in the background. Stop only processes you started. No servers left running. Never remove another's lock.
- Files: no git. Back up a file you did not create before the first edit (`_backup/<id>_2026-12-26/`). Delete your own screenshots after looking at them, except four final ones: `_dbg/<id>_{cockpit,right,out,night}.png`. Do not touch `dist/`, `_release/`, the server, or the other aircraft.
- Text in the game: short plain Turkish; lettering inside the cockpit as in the real aircraft.
- Known harmless noise: X3595 / X4000 shader warnings, "quantize: Skipping TEXCOORD_0".

## Done means
You looked at day and night pictures in the real game yourself, flew it, clicked the switches, compared with photographs. Work for about two and a half hours at most, best things first: something that flies in the first hour, then quality. Report in at most 250 words: what is there, numbers (triangles, draw calls, frame time, flight figures), picture paths, sources and licences, what is weak or unchecked.
