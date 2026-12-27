# F-117A office: measurements, references, state of the work (26 Dec 2026)

Belongs to `docs/OLD_JETS_BRIEF.md` (goal, rules) and `docs/FIGHTER_BRIEF.md` (pipeline, tests, quality bar). This page holds what was already
measured, so nobody has to do it twice.

## State
- `tools/gltf/jets/kit.mjs`: drawing and modelling kit for panels in millimetres (one 4096² atlas at 5 px/mm drawn as SVG + height map → colour,
  normal and roughness; parts that move become own nodes). `Kit({id,px})`: `sheet, strip, patch, uv, add, face, part, spare`; `Face`: `paint, plate,
  put, text, line, screw, key, knob, toggle, screen, pol, tick(s), arc, round, gauge, needle, drum, card, ball, light, rotary, guard, thumb, breaker,
  dzus, board, group, lines`; free helpers `solid, lathe, skin, tube, curve, slab, sheetOf, move`; output `draw(kit, sharp)`, `write(doc, kit, sharp)`.
- `tools/gltf/jets/f117_front.mjs`, `front()`: **written, syntax ok, never run**. Has: centre panel, both CMDI displays with keys, sensor display,
  AUX NAV, armament panel, trims, radar altimeter, turn/slip, standby attitude, warning lights, AOA / BETA dials, roof captions, DEP and HUD control box.
- **Missing**: left wing, right wing, two knee panels, pedestal, HUD glass and frames, glareshield; side consoles and side panels
  (`f117_side.mjs`), pack config (`f117.mjs`, key `pit`), cockpit class (`sim/f22/f117office.js`), hook in `f117aircraft.js`, `?pit=old`.

## References (look only, nothing of them goes into the game)
- Flight manual TO 1F-117A-1A: `_dbg/f117ref/man/`. Cut-outs: `_shots/f117_pn.png` (main panel, whole), `_shots/f117_c1..c10.png` (c5/c6 left console,
  c7/c8 right console, c9/c10 side panels), `_shots/f117_dep.png` (data entry panel), `_shots/f117_s1..s3.png` (display pages, HUD).
- Photographs: `_shots/f117_ref3.jpg` = `_dbg/f117ref/c/k03.jpg` (USAF, colour), `_dbg/f117ref/Lockheed_F_117A_*.jpg`, `_dbg/f117ref/nmusaf_*.jpg`.

## Main panel, scale of `f117_pn.png`: 0.765 mm per pixel
Origin of the centre face = pixel (365, 820). Left wing u = (px − 48)·0.765, right wing u = (px − 1131)·0.765. Left knee px 20–402 × y 820–1035.
Positions as pixel (x, y), r = radius in mm:
- **Left wing**: VVI (252,557) r35 · drag chute handle (322,552) · reset (347,498) · ADI (291,657) r45 · hook light (184,611) · airspeed (193,668) r35 ·
  altimeter (207,763) r47 · clock (115,763) r37 · HSI (313,765) r45.
- **Right wing**: accelerometer (1207,526) r35 · hydraulics (1186,600) and (1238,600) r18 · oxygen (1306,583) r32 · engine panel x 1147–1270,
  y 632–815 · CANOPY UNSAFE (1364,631) · fuel quantity x 1280–1400, y 657–803 · reset (1412,791).
- **Left knee**: gear lights x 288–357, y 851 · LDG/TAXI (267,900) · gear handle (328,905–1000) · horn silence (376,1000) · emergency brake (165,978) ·
  brake (207,972) · anti-skid (266,972) · emergency gear handle (160,880).
- **Right knee**: annunciator x 1137–1285, y 848–1007 (4 columns × 10 rows).
- **Pedestal** x 628–870: UHF x 654–840, y 838–935 · ICS y 940–1075 · pedal adjust (653,1130) · cabin pressure (818,1128) r35.
Scales of the cut-outs in mm per pixel: c3 .296 · c1 .295 · c5 .3356 · c6 .398 · c7 .2694 · c8 .423.

## Consoles (two columns of 146 mm per side, about 980 mm long)
- Left inner: engine data events, EPU / APU, laser, throttle panel, autopilot, ejection handle, low-observable recorder, map container.
- Left outer: fuel, flight controls, trim, PAL, weapon interface, anti-g, AMAD / EPU.
- Right inner: AHRS fast erect, electrical, CDU, IRADS, KY-58, oxygen hose, fault panel.
- Right outer: AHRS, oxygen regulator, IFF, TACAN, ILS, antenna, ECS, EDTM.
- Side panel left: breakers, weapon bay ground switch, cockpit and external lights, seat adjust. Right: refuelling handle, misc, anti-ice, canopy crank, breakers.

## Displays
- HUD fig. 4-4, HSD 4-14, STATUS 4-15, VSD: ground speed upper left, boxed heading, vertical speed scale right, Mach above the boxed airspeed left,
  boxed altitude right, pitch ladder, bank scale ±10/20/30, D / TTG / RNG lower left, DME lower right. HSD keys: HSD MAP STAT SMD DFRM.
- Data entry panel legends: SPD TOT SNAV EDIT TRK SEL MAP DP RCRD / ALT ILS VNAV HNAV ATK STR TM SRCH.

## Geometry (body frame; model = body + centre of gravity (0, .5, .2); metres, z aft)
- Canopy: F0 (0,.621,−6.85), A (±.42,.70,−6.20), B (±.88,.62,−5.10), P (0,1.451,−5.20), Q (0,1.101,−3.20), C (±.62,.80,−3.20). The outside model has a
  wrong centre post in the two front panes: remove. Hide the skin's own tub inside.
- Opening edge (.36,.745,−6.18), (.385,.762,−6.118), (.796,.699,−5.11), (.80,.695,−5.10), (.569,.853,−3.364), (.55,.837,−3.22).
- Console tops y ≈ .42, x ±.262…±.556, z −5.25…−4.25; sills y .70–.73; floor −.01. Eye (0, 1.10, −4.72) (old .88 stays with `?pit=old`), set in `flight/f117.js`.
- Centre panel: middle (0,.784,−5.42), 586 × 425 mm, leaned 14°; wings turned 16° towards the pilot (constants at the top of `f117_front.mjs`).
- HUD glass 138–150 mm wide, bottom (z −5.50, y .995), top (z −5.36, y 1.165).

## Real parts to borrow
- `_dbg/jets/work/f15_pit0.glb` shifted by (0, −.302, +.28): stick mast, throttles, pedals. F-16 grip (`f16_parts.glb`). ACES II seat (`_dbg/f22x` / `parts.mjs`)
  at about (0, 1.17, −4.53).

## Functions that must survive
Everything of `sim/f22/f117cockpit.js`: live IRADS picture, bomb bay switch, master arm, drag chute, cautions, fire lights, cold start, canopy, lights.
