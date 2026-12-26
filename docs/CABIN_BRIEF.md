# Cockpits of the small aircraft (December 2026)

The user, in this order: "all the small aircraft are bad inside" and "take the cockpits of ALL the small aircraft you added
from FlightGear, the Vision Jet too". So: a complete ready-made FlightGear cockpit per aircraft (cabin shell, panel, seats,
yokes, levers), in our own daylight and with real surfaces. Target: the look of Roblox "Project Flight" or better: bright,
readable, real materials. Rules of taste and working rules: `docs/PASS_2026-12_BRIEF.md` (read it first).

What was wrong before (pictures: `_dbg/small/now_<id>_{0,1,2}.png`):
- lit by the open sky and a fill lamp: nearly black (c172, lj35, sf50) or one flat grey (c402, b350, sr22)
- flat colours: no leather, no carpet, no grain
- some source models are simply poor (c402, pa18, sr22, b350)

## 1. Model: the whole FlightGear cockpit, nothing built by hand

| aircraft | source | licence | where |
|---|---|---|---|
| b350 | C-FWES King Air 350 | GPL-3.0 | `_dbg/cand/ka350/KingAir-350` |
| c402 | magnetic-eagle Cessna 310 (widened to the 402's cabin) | GPL-3.0 | `_dbg/cand/c310` |
| pa18 | J3Cub team, `Models/PA-18.xml` (their PA-18, not the J-3) | GPL-3.0 | `_dbg/fgga/J3Cub` |
| sr22 | bartacruz SR22T (without the `pilot` figures): done, good example | GPL-2.0 | `_dbg/cand/sr22t` |
| sf50 | the same Cirrus SR22T cockpit (FlightGear has no SF50): done | GPL-2.0 | `_dbg/cand/sr22t` |
| c172, b58, g115 | already FlightGear: light and surfaces only | | `assets/models` |

`_dbg/cand/*.glb` are quick conversions of these, for looking at (`lit.sh`, below). Conversion, frames and FlightGear property
mapping: `docs/FG_IMPORT_BRIEF.md`; examples `tools/gltf/pack_sr22.mjs`, `pack_b350.mjs`: one pack script per aircraft, which
makes the file again from the source in one go. Keep our exterior model, flight model and systems.

- Everything that works today must still work: every clickable control, live gauge and screen, moving lever, checklist
  highlight (`guide` names!), lesson step, night lighting. The cockpit classes find parts by FlightGear instance and object
  name, so a new model needs the new names. Gauges move by FlightGear property: map them in `<id>Props.js`.
- Use the source's own instruments and screen frames. Screen contents: ours, drawn on the source's screens.
- Give seats, carpet, side walls, headliner and panel their own materials (`--noatlas` for the cabin sheets), so that each can
  get its surface. Do not enlarge or repaint sheets that are sharp enough.
- The cabin must sit inside our fuselage: nothing of it may stick out, and from the seat nothing of our exterior may show
  through walls or cover the windows. Move / scale the cabin a little, hide or cut exterior parts from inside if needed.
- Backup of what you replace: `_backup/cabin_2026-12-25/`. Licence file `assets/models/<id>_pit-LICENSE.txt`: rewrite.

## 2. Light: bake it

    node tools/gltf/cabinlight.mjs in.glb out.glb --eye x,y,z --eye x,y,z --eye x,y,z --blockers assets/models/<id>.glb@dx,dy,dz

- `--eye`: pilot, copilot, a rear seat, in the frame of the pit file
- `--blockers`: our exterior, moved into the pit frame, so that no light comes through walls the cabin file does not have
- `--outside "^(fuselage|wing)"`: outer skin that sits inside the pit file; `--drop <regex>` leaves parts out
- first runs with `--rays 32 --bounces 3` (1-3 min), the final one with the default (4-8 min). Always in the background
- grey colour factors on textured materials are set to white by the tool (FlightGear multiplies them in display space, here
  they turned cabins black); `--keepcolor <regex>` for the exceptions

## 3. Surfaces: `sim/aircraft/cabinLight.js` (its header explains the calls)

    const cab = (this.cab = CabinLight.of(this.root, { gain: 1.6 }));      // null if the file was not baked
    cab?.dress(this.root, [[/seat/, 'leather'], [/carpet|floor/, 'carpet'], [/panel/, 'crinkle', { rough: 0.8 }], [/pilot/, null]]);
    // one sheet for many things: { base: 'plastic', rects: [[u0, v0, u1, v1, 'leather'], ...] } instead of a name
    cab?.adopt(this.pit.model, [groups or meshes made in code]);           // they take the light of their neighbours
    cab?.update(this.ac.root, this.world);                                 // every frame

- kinds: leather carpet cloth headliner crinkle plastic metal; overrides `rough`, `tile`, `bump`
- exterior materials and glass stay with the world; do not set `envMap` on cabin materials and take them out of `_bindEnv`
- the old daylight fill lamps go to 0 by day; panel and dome lights at night stay
- working examples: `sim/aircraft/b58/b58Cockpit.js` (SURFACES, dress, adopt), `sim/aircraft/c172/c172FGCockpit.js` (rects)

## 4. What the pilot must see

- screens on and readable with the engines running, dials readable without leaning forward
- the panel's lower edge and the yoke in view, the horizon above the coaming: adjust `pilotEye` / `viewPitch`
- no gaps to the outside, no floating parts, no walls that vanish when the head turns, rear seats included
- night: panel light and dome light still work

## 5. Checking: three steps, cheapest first

    _dbg/small/lit.sh <name> "<query>"...            # one glb under daylight, no game code (page _dbg/small/lit.html)
    node _dbg/small/pit.mjs <tag> <id> "<views>"     # the REAL cockpit class, systems and sky over an empty apron: seconds
    _dbg/small/game.sh <tag> <id>                    # the real game: 1-3 min plus the queue for the graphics card

`pit.mjs` is the one to work with (options in its header: views, time of day, own JavaScript before a picture; errors and the
systems' state are printed). Use `game.sh` only at the end, once or twice. The first two take `_dbg/view.lock`, the last one
`_dbg/gpu.lock`; never remove a lock that is not yours. The machine is short of memory: one heavy command at a time, bakes and
conversions in the background, never two browsers of your own.

Views of `pit.mjs` are in degrees: `"yaw,pitch[,right,up,back[,fov]];..."`. Since 25 Dec 19:28 its sun shadow is the one of the
game (before, sun leaked through roofs: older pictures show cabins too bright).

Look at the pictures at full size, compare with `now_<id>`, and be hard on them. Report what is still weak.

## 6. Traps already paid for

- `prune()` of gltf-transform drops the UVs of untextured materials: `prune({ keepAttributes: true })`, or screens stay black
- labels of switches that our systems use differently: repaint the label on the source sheet (see `paint()` in
  `tools/gltf/pack_sf50pit.mjs`), never leave a wrong word on the panel; a control the source leaves fixed gets an animation
- moving a part = changing the .ac before the conversion (`tools/gltf/acedit.mjs`); widening / fitting a shell into our
  fuselage: `tools/gltf/fitshell.mjs`
- test every control by script: click each one, compare the systems' state before and after (`_dbg/srch/guides50.js`)
