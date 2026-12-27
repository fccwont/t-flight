# SR-71A front office: measurements, references, structure (26 Dec 2026)

Belongs to `docs/OLD_JETS_BRIEF.md` (goal, rules) and `docs/FIGHTER_BRIEF.md` (pipeline, tests, quality bar). What was measured on the drawings
and where it sits in the code, so nobody has to do it twice.

## Files
- `tools/gltf/jets/sr71_front.mjs`: centre panel, two angled side panels, annunciator pedestal. `sr71_side.mjs`: both consoles, throttle quadrant.
  `sr71_tub.mjs`: tub, sills, hood, window frames, canopy inside, compass, pedals, stick, seat, straps, wall lamps. `sr71_kit.mjs`: panel kit (copy
  of `kit.mjs` with two repairs: `sheetOf` calls `ShapeUtils.triangulateShape` without `new`, flanges of the dials are open). `sr71.mjs`: config (key `pit`), colours.
- `node tools/gltf/jets/sr71_pack.mjs [--part front,wings,ped,side,tub] [--mid] [--nolight] [--rays 128]` → `assets/models/sr71_office.glb`. The light bake
  (`cabinlight.mjs`) only under `_dbg/bake.lock`. `--mid` stops before the light (about a minute), `--pictures`
  keeps the last bake and only renews colours and lettering (geometry must be unchanged). Result: about 238 000 triangles, 4.1 MB, two pictures of 4096 px.
- `sim/f22/sr71office.js`: what the instruments show, captions, switches, map projector, names. Hook in `sim/f22/sr71aircraft.js`; `?pit=old` = the
  cockpit before (`sr71cockpit.js`, `sr71fgpit.js`, `sr71_pit.glb`), also taken when the new one fails to load.

## Light and paint
- Small windows: the baked light averages 0.06, so the office needs `gain` 8.5 and `soft` 0.34 (fighters under a bubble canopy 2.6 and 0.5). `floor` 0.02 keeps
  the dial faces darker than the panel. The panel then has the brightness of the Su-35 and MiG-29 panels (mean 38 of 255 by day).
- `sr71_pack.mjs` lifts `_LIT` to at least 0.034 / 0.02 (square-root coded) after the bake: foot wells are dark, never black.
- Paint wear (blotches) is worked out in the shader for the parts with a plain colour: `WEAR` in `sr71office.js`, limits of that corner of the picture in `uFoot`.
- Lettering glows at night by its colour (`LIT` in `sr71office.js`): pale and nearly colourless = lit, so the bluish sky half of the horizons gets almost none.
- The canopy glass mesh of the outside model also contains the 25 glasses of the model's old dials; `sr71aircraft.js` drops them when the office is loaded. The
  canopy skin (a piece of 74 triangles) and its side panes hang on the same hinge as the inner frame, so the canopy opens outside as well (not with `?pit=old`).
- Dials with a square flange (`gauge({ flange })`): the flange has an opening and the face lies on the panel. In `kit.mjs` the flange is closed and covers
  hands with `w0` below 2.2 mm.

## References (look only, nothing of them goes into the game)
- Flight manual SR-71A-1, declassified: https://archive.org/details/0003756-lockheed-sr-71-03. Pages in `_dbg/sr71ref/man/hi/`: 0039 centre panel (fig. 1-12),
  0040 side panels (1-13), 0041 left console (1-14), 0042 right console (1-15), 0043 annunciator panel (1-16); throttle quadrant fig. 1-6.
- Photographs `_dbg/sr71/ref/`, `_dbg/sr71ref/wm/` (USAF / NASA / Wikimedia Commons).
- Outer skin of tub, windshield and canopy: FlightGear Lockheed-SR71 (FGAddon, GPL-2.0-or-later), so that it fits the outside model.

## Scales (point = pixel of the page shown 1429 wide, original / 1.4584)
The drawings carry no dimensions. Scale from standard instrument sizes: 5-inch ADI and HSI plates (265 points = 130 mm), 2-inch gauges (108–118 points),
146 mm wide console panels. So sizes are good to about 3 %, not surveyed.

| Drawing | mm per point | origin u, v (mm; u right, v up) | size |
|---|---|---|---|
| Centre panel | 0.49 | u = (x − 752)·0.49 + 290, v = (1304 − y)·0.49 | 563 × 470 |
| Left side panel | 0.48 | u = (x − 61.5)·0.48, v = (1342 − y)·0.48 | 284 × 400 |
| Right side panel | 0.48 | u = (x − 688)·0.48, v = (1421 − y)·0.48 | 298 × 436 |
| Pedestal | 0.343 | u = (x − 742.5)·0.343 + 128, v = (1512 − y)·0.343 | 254 × 310 |
| Left console | 0.476 | main column x 478–785, outboard x 255–475, front end y 258 | |
| Right console | 0.476 | main column x 677–980, outboard x 980–1120, front end y 238 (SAS panel y 293) | |

## Centre panel, drawing points (x, y) → radius in mm of the dial
- Upper row: drag chute handle (275,733) · L UNSTART (370,612) · CIT (370,694) r23 · airspeed / Mach (522,670) r37.5 · angle of attack (628,410) r26 ·
  standby attitude (760,398) r26.6 · SHAKER / CAUTION / WARNING (915, 379 / 411 / 438) · clock (962,519) r28.6 · altimeter (985,672) r36 · R UNSTART (1131,614).
- Middle: ADI (753,619) r42.5 · HSI (754,892) r43 · triple display KEAS / altitude / Mach (530,875) 85 × 92 mm · CIP (381,900) r23.4 · bay temperature
  (206,851) r23 · spike position (324,1020) · forward bypass (436,1021) · G (553,1024) r17.4 · vertical speed (977,866) r32.6.
- Lower: spike knobs (240 / 347,1146) · bypass knobs (454 / 560,1147) · restart (208 / 315,1250) · trims (384 / 478 / 572,1249) r17.8 · map projector
  x 620–886, y 1007–1303, picture 111.7 × 98 mm · display mode (932,1014) · hydraulics (1008,1122 and 1236).
- Engine columns x 1128 and 1239.5: rpm y 701, fire 788, EGT 868, nozzle 995, fuel flow 1112, oil 1225, all r23.4–23.6.
- Every other position stands as a number in `front()` and `wings()`; the pens there take drawing points directly.

## Scales of the dials (manual text)
CIT 0–500 °C, 50° marks to 300, then 10°, limit 427 · tachometer to 10 000 rpm, small dial 1000 rpm a turn · fuel flow to 95 000 lb/h, marks every 5000,
five-digit window · nozzle position 0–10 · centre of gravity 14–30 % in 1 % marks · KEAS lamp above 470 KEAS below Mach 2.6 · fuel derichment at 860 °C EGT ·
spike 0–26 inches aft from Mach 1.6 to 3.2 · map projector lamps 1-2-3.

## Geometry (pit frame, metres: x right, y up, z aft; body = pit + (0, 0.9, −5.25))
- Pilot's eye (0, −0.18, −10.25). Centre panel: lower middle (0, −0.788, −10.846), upper edge leaned away 12°. Side panels turned 26° to the pilot.
- Pedestal: upper edge (0, −0.80, −10.832), 25° from vertical, 312 mm long. Consoles: top y −0.846, falling 3° to the tail, front end z −10.735, inner edges x ±0.262.
- Stick base (0, −1.06, −10.625); seat front z −10.525, back z −10.17; loop between the knees z −10.55. Canopy hinge (0, 0.169, −9.616), opens 38°.

## Functions
Live: all dials, drums, 48 annunciator captions (33 with a condition, the others only light in the lamp test), master caution / warning with acknowledge, inlet unstart lamps, map projector with track, target
and airports. Working switches: battery, start cart (interphone call), throttles (drag; click = start that engine), gear, emergency gear, drag chute, canopy lever,
landing light, anti-collision, autopilot, trim, recon cameras (stick), spike and bypass knobs and restart (instruments only: the flight model has no inlet), altimeter
setting, heading, course, panel / flood / console / storm lights, lamp test. The rest keep their position and tell their name.
A click on the foot of the stick folds it away (it stands before some captions of the pedestal) and brings it back. The caps of round lamps are dark while they are off
(`part.back = 0.25` marks them for the shader). The released chute stays behind on the runway; a new one is packed after 5 s at a standstill or in the air. From
outside the cockpit is drawn while the canopy is open and the camera is within 30 m (`lookIn` in `sr71aircraft.js`).

## Measured and checked (27 Dec 2026)
- `_dbg/sr71ref/perf2.sh` (runway XMIL, 1920 × 1080, quality high, laptop busy with other jobs, one sample of 5 s each): SR-71 120 ms, F-15 121 ms per frame;
  own draw calls 11 against 60 (plus 13 for shadows, which were only being drawn in the SR-71 run); cockpit about 238 000 against 253 748 triangles.
- By mouse in the real game: cold start, 24 switches in flight, gear lever, landing light, anti-collision, canopy; `?pit=old`; day and night.
- Landing on XMIL with a script pilot (`_dbg/sr71ref/srpilot.js`, `srland.js`, also without a browser: `landsim.mjs`): touchdown 146 kt, 220 ft/min, chute pulled at
  145 kt, released at 77 to 80 kt while rolling, stop 1 800 m past the threshold, no errors in the log.
- Türkiye world, LTAG (`srearth.js`): take-off to 3 900 ft, gear up by mouse; speed, altitude, heading, climb, fuel, TACAN and map projector agree with the aircraft,
  panel as bright as on the island (median 45 of 255).
- Click test of all 281 zones from the seat, head moving as in the game (`clickgame.js`): 269 at their centre; the captions behind the stick grip after a click on the foot
  of the stick. After that run the thigh guards were lowered (autopilot pitch wheel) and the foot zone shortened: checked by calculated rays only, not in a picture.
  With the stick in place two captions stay hidden behind the grip (GEN BUS TIE OPEN, E BAY OVERHEAT), about nine more are partly behind it.

## Open points outside these files
`sim/f22/recon.js`: the missile sites of the island (range 45 km) also fire at an SR-71 on final to XMIL, 23 to 27 km away: hull 44, 18 and 8 % left after three landings.
