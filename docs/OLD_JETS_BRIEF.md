# F-117, B-2, SR-71: new cockpits from real parts (after the four fighters)

The user (Turkish) called the old cockpits of the combat aircraft "AI yapmış, iğrenç": flat boxes, hand-drawn dials, too dark. They want
what FlightGear and MSFS show. F-22, C-17, A400M, F-15 (and F-14, MiG-29, Su-35) are the standard now. **Read `docs/FIGHTER_BRIEF.md`
first**: pipeline, tests, quality bar and rules are the same; this page only says what is different.

No finished free cockpit exists for these three (searched: GitHub, FGAddon, Sketchfab; see `docs/MODEL_SOURCES.md`). So they are put
together from real parts of related aircraft, laid out after photographs of the real one, with baked daylight.

## Two ways, use both
1. **New office on the fighter base** (best): a pack config `tools/gltf/jets/<id>.mjs` with a `pit` key, cockpit class on `jetpit.js`.
   Tub, consoles, seat, stick, throttles, pedals, gauges, knobs, switches, panel screws come from converted cockpits (`parts.mjs`:
   `borrow`, `graft`, `shade`, `recolor`; the Su-35 did the same: `tools/gltf/jets/su35_front.mjs`).
2. **Baked daylight for what is put together in the page**: `node tools/gltf/pagecabin.mjs <id>` takes the finished cockpit out of the
   running game, works out the light and writes `assets/models/<id>_cabin.bin`; `main.js` picks it up (`sim/aircraft/pageCabin.js`).

## Real parts at hand (all with licences that allow it; name the authors in the credits)
| source | licence | good for |
|---|---|---|
| F-15C pit (`assets/models/f15_pit.glb`, raw conversion `_dbg/jets/work/`) | GPL-2.0+ | US consoles of the 1980s with all their panels, steam gauges, ADI / HSI, MFD with 20 buttons, throttles, stick, pedals, gear handle, master caution, ACES II seat |
| F-16 parts (`assets/models/f16_parts.glb`, source `_dbg/jets/f16src`) | GPL-2.0 | side consoles, MFD frames, up-front keys, throttle |
| F-22 (`assets/models/f22x_pit.glb`, source `_dbg/f22x`) | GPL-3.0+ | large displays, ACES II seat, harness, up-front panel |
| F-14B (`assets/models/f14_pit.glb`) | GPL-2.0+ | older US gauges, wing sweep and tape instruments |
| C-17 deck (`_dbg/c17d`), A380X deck | CC BY-NC 4.0 | large glass displays, glareshield panels, pedestal, crew seats, overhead panels |
| FGAddon Lockheed-SR71 (`_dbg/fgsr71`) | GPL-2.0+ | the real SR-71 front panel and instruments |

## Per aircraft
- **F-117A**: single seat. Photographs: USAF 061006-F-1234S-009 / -014, NMUSAF 85-0806 (copies `_dbg/f117ref/`). Black "house-shaped"
  panel: left and right monochrome 5 inch displays with 20 buttons, the large IRADS picture between them, standby attitude below it,
  airspeed / AOA / BETA left, vertical speed / altitude right, engine counters, 24 caution lights right knee, gear handle left knee; HUD of
  the F/A-18 type; ACES II; five flat panes with thick black frames. Keep the functions of `f117cockpit.js` (live IRADS picture, bomb bay,
  drag chute, master arm, checklists).
- **SR-71A**: single seat front office. Photographs: NASA / USAF public domain, 360 degree reference
  https://github.com/jallison1193-crypto/sr71-blackbird-3d-reference-pack (look only). Instruments of FGAddon Lockheed-SR71 stay; what has to go
  is the self-made tub, consoles, seat and annunciator boxes. Keep: camera / reconnaissance functions, inlet spike controls, TDI, map projector.
- **B-2A**: two seats, glass cockpit: four 6 inch displays per pilot in two rows, engine displays in the middle, centre sticks, throttles on
  the left of each seat, ACES II, dark grey. Research and layout: `docs/B2_COCKPIT.md`. Keep: `b2ap.js` autopilot, `b2mfd.js` pages, bomb functions.

## Rules in addition
- Own files only: `sim/f22/<id>*.js`, `tools/gltf/jets/<id>*.mjs`, `assets/models/<id>_*`. Back up first (`_backup/<id>_2026-12-26/`).
- The old cockpit must stay available with `?pit=old` until the lead has looked at the new one.
- All functions that worked before must still work: click test (`clk=1`), cold start with the mouse (`_dbg/jets/cold.sh`), night.
- **While the user plays** (`curl -s http://127.0.0.1:47821/discord.json` answers) no pictures, no light calculation: `sh _dbg/wait_user.sh`.
- At most 250 000 triangles, about 120 draw calls together with the outside; frame time not above the F-15's.
- Report in at most 200 words: what is new, sources and licences, numbers, picture paths, what is weak or unchecked.

## New since the fighters (26 Dec, evening)
- **Every picture and test of the game with `&noaerial`** in the query: this PC has a private map key; its imagery must never get into a shipped picture. Use `_dbg/g22p.sh` instead of
  `_dbg/g22.sh` (same arguments) and add `&noaerial` to the query string.
- `tools/gltf/jets/kit.mjs`: panels in millimetres (lettering, keys, knobs, toggles, gauges, needles, drums, screens, lamps) drawn into one 4096² atlas with height map → colour, normal,
  roughness, plus real bevelled geometry. Written for the F-117 front panel (`f117_front.mjs`), never run yet. Usable for all three.
- How the Su-35 agent did the same job: `tools/gltf/jets/su35.mjs`, `su35_front.mjs`, `su35_atlas.mjs` (atlas repack), `sim/f22/su35cockpit.js`, `su35pages.js`. `shadowSide = BackSide` on materials
  removes weave-like self shadows.
- Animation tables with descending input are sorted now (`interp()`); drums follow the FlightGear rule.
- An opaque material with `depthWrite: false` gets painted over by the sky (the sky dome is drawn last now): make such a material `transparent`.
- The loading picture `assets/ui/load/<id>.jpg`, menu, card and fly models stay as they are (outside does not change).
- Finished cockpits to measure yours against: `_dbg/su35_cockpit.png`, `_dbg/mig29_cockpit.png`, and the F-15 in the game.
