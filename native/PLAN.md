# T-Flight native: rpp + OpenGL and Vulkan

Decided on 2026-12-27: the game leaves the browser. The program is written in Rain Plus Plus (rpp, the language of the friend behind
rowrain.com), drawn with OpenGL first and Vulkan afterwards. The browser game (`sim/`, `flight/`, `assets/`) stays as it is and stays the
released one until this one has a setup of its own.

## Two programs, one source
- `native/build/T-Flight.exe` draws with Vulkan 1.3. On a computer that cannot do that it starts `T-Flight-OpenGL.exe` beside it.
- The sources (`native/src/*.rpp`) are written with OpenGL's words. For the Vulkan version `tools/native/vulkan.mjs` copies them and puts
  `vulk.` in front of every `gl…` call; `vulk.rpp` speaks these words on top of `chip.rpp` (device, memory, command lists, window).
- Shaders: Vulkan wants them translated beforehand. `native/data/shaders/all.bin` holds all of them (SPIR-V). When a shader is missing the
  game writes its text to `native/data/shaders/want/` and draws nothing with it; `node tools/native/spirv.mjs` translates these texts and
  adds them. After a change of any shader text: run the Vulkan version once with every aircraft concerned, then the tool, then again.
- `blocks.bin` = the program that packs pictures (`node tools/native/spirv.mjs --blocks` after a change in `blocks.rpp`).
- `pipes.txt` = which programs were used in which state; the pipelines for them are made on several threads while the game loads.

## Speed: what the graphics chip is spared
- `cover.rpp`: clouds behind the panels of a cockpit are not worked out (a small picture of what stood close in the picture before).
- `frame.rpp` `tables()`: the noise in the paints is read from tables (units 16 and 17) instead of being worked out for every point.
- `frame.rpp` `sparing()`: the pass of the hot air behind engines is left out while nothing is hot (`haze.rpp`).
- `fields.rpp`: airport things that stand many times are chosen one by one: only what is in view and larger than a point.
- `vulk.rpp`: shadows are drawn without a pixel program.
- Measured with `bash _dbg/tw/heavy.sh <name> <lines> words…` (every draw) and `bash _dbg/tw/costs.sh words…` (every pass);
  `bash _dbg/tw/fair.sh "words" <seconds>` compares two programs in a visible window with rests between (the laptop slows down when hot).

- `chip.rpp`/`vulk.rpp`: Vulkan moves pictures out of half-empty blocks of memory while nothing else happens (`--talk` reports it).

## A picture finer than it is drawn, and the light in the cockpit
- `crisp.rpp`: every picture is shifted by another sixteenth of a point; what is drawn with half the points per side ("Çözünürlük %50") is collected in
  a picture as large as the window. Where a point was before follows from its distance and from what it belongs to: the alpha of the scene says so
  (0 = own aircraft, 0.25 = its displays, 1 = the world, 32 … 58 = one of up to fourteen others that move; `frame.rpp` `label()`; new displays have to be
  added to `f.painted`). The others are those of `fleet.rpp` (aircraft, vehicles, missiles …): `number()` picks the ones that are large enough in the picture,
  their two last places (`now`, `was`) say where a point of them was before. Whatever moves by itself has to go through `Fleet.pose()` once per picture, or
  it smears. What is transparent writes no alpha (`arrange()`). Textures are
  read finer accordingly (`glTexEnvf` with GL_TEXTURE_LOD_BIAS). After the scene nothing may touch its distances (`overlaid()`).
  When the light wanders over the panels or a figure changes, the new points take over at once; a thin line that one picture hits and the next
  one misses must not count as such a change (the alpha of the collected picture remembers the pattern of the last pictures, `fine`).
  The same alpha remembers which points belonged to the own aircraft (+0.5). Where such a point now shows the world, and the world has moved against the
  aircraft there by more than half a point of the window (`moved()` says how the aircraft itself moves over the picture), the new points replace it at once:
  its outline would trail behind it otherwise. For the same reason points with a part of the aircraft in them do not count for the world beside it.
  When the camera passes the aircraft quickly (fly-by, turning round it by mouse) less of what was collected is used for the aircraft itself
  (`uFar.z`), for its outline changes from picture to picture.
  Cars and people are not known to the collecting: they leave a trail of some few pictures at their edges.
  A point that is no number (a missile that has just been fired) must never get into the collected picture: it would spread there and turn all around it black.
  Such points are left out (`sound`), and the last line of the shader lets only numbers through. Keep both when the shader is changed.
  Cost: `tools/native/test/bench.py` compares versions of this shader by turns in fifteen seconds. What counts on the Iris Xe is how many values are alive at
  the same time (a `return` in the middle, a second version of the same colour), not roots and powers, nor the format of the small picture.
- `iris.rpp`: the eye gets used to the cockpit: by day its dark parts are lifted, weighted towards what the pilot looks at; displays and the world
  outside stay as they are. `wanted` = brightness of the panels, `most` = how far they are lifted.
- Labels: many cockpits have their letters on sheets that are cut out by the alpha; seen from the seat these thin letters fall apart. `frame.rpp`
  `soften()` draws the parts named in `native/data/aircraft/soft.txt` a second time, mixed with the panel behind them. The list is made by
  `python -I tools/native/soft.py <id>|all` from the raw recordings; **run it again after every new recording**.
- Night: the letters of the panels glow by their brightness in the art (`_integral` in `sim/aircraft/*/*Look.js`). Look at a cockpit whose colours were
  changed with `--time=21` as well: lifted art also lights the white knobs and makes the lamps too strong. In the 777 letters and knobs are told apart by
  what lies around them in the art. A lamp under the glareshield must not stand where the glass of a display mirrors it to the pilot.
- The edges need two samples instead of four as long as pictures are collected (`--samples=4` for comparison).
- For tests: `--plain` without the collecting, `--unlit` without the lifting, `--patch=<file>` (old line, new line, …) changes the shaders of both
  without a build, `--since=<seconds>` begins the test pictures later.

## Places at the airports
- `node tools/native/airports.mjs` writes `native/data/airports.txt`; runways of the 116 drawn airports are those of the drawing.
- `node tools/native/stands.mjs` measures for every aircraft where it fits between buildings, posts and parked aircraft, with its nose wheel on
  the point (`native/data/fields/stands.txt`); **run it again for every new aircraft**. `chooser.rpp` shows only these places,
  `fields.keep()` clears the place of parked aircraft, `solids.rpp` keeps the ground vehicles out of the terminals, `ramp.rpp` sends vehicles
  to parking places only.

## Flames
- `flame.rpp`: one hull per nozzle, the light in it is added up step by step by the graphics chip; table `of(id)` = nozzles of every aircraft.
  Tuning without a build: `--flame=<file with the light shader>`, `--burner=x:y:z:r:length:cool:cell:width`, `--do=1:thrust=1`,
  `node _dbg/flame/syntax.mjs` checks the text, `python -I _dbg/flame/proto.py` draws it without the game.

## A transport with its escorts
- `convoy.rpp` decides where a C-17 and its four or six F-22 or F-15 want to go, `combat.rpp` moves them (`onward`), shoots, counts damage and draws
  the marks. Mission "Kargo konvoyu" (start word `convoy`, 6 km behind them, not noticed yet), or a chance meeting: of the waves of opponents the
  first is a convoy in one of two cases, later ones in one of three, every third one at least (`waves()`, `meet()`).
- Calm: closed up, one frame for all of them. Noticed (nose within 72° and nearer than 13 km, F-22 7.8 km; 3.3 km from every side; 40 s within 6.5 km; a shot):
  the lowest number gives orders on the radio. Two go for the player from two sides (one on easy, three on hard, one more near the transport),
  whom he follows leads him in front of the other one, whoever is too close flies out and comes in again, whoever has no missiles left changes places,
  two stand between him and the transport like gate posts, the rest stays beside it. Without the transport the nearest ones attack, the others go home.
- The transport needs three missiles or about 130 shells. The escorts' guns (`shells()`, `spread()`, numbers of each level in `hard()`): he has to be in
  the sight for a moment first, the first burst of everybody who gets behind him goes past him (its tracers are the warning), only one of them fires
  at a time. Who flies straight on is shot down after about a minute on easy, 40 s on normal, half a minute on hard.
- Without a window: `python tools/native/test/convoy.py` builds `convoy.rpp` with the few functions it needs (17 s) and flies 30 battles against a simple
  pilot, one line each; with words like `"dodge 6 2 150 hits crossing"` one battle with everything that is said and a picture from above.
- In the game: `--from=LTAC:03C:convoy`, `--convoy=1 --waves=3` (chance meeting after 3 s), `--seed=<n>` (another kind), `--foe=1` (camera beside the
  transport, 2-7 escorts), `--do=5:cargo=500,8:wound=0.4` (transport 500 m in front of the nose; 40 % of its health, 0 = it falls).

## Friends, called over the radio
- Key 7 or "Telsiz" in the bar opens the radio (`comms.rpp`, window `#radiowin`): first the frequency of this flight (said at the beginning and as soon
  as there are opponents; typed with the digits or Enter), then how many (1-4) and with what (F-22, F-15, F-16, F-14, Su-35, MiG-29, A-10). Eight aircraft for
  one flight, four at once. Only in fighter flights alone: not online, not for bombers, transports and the display aircraft. As long as it is open it has
  the digits, Tab, Enter and Backspace (`v.mute`, `dialing` in `keys()`); no frequency contains a 7.
- `support.rpp` decides: they appear 9 s after the call 12.5 km behind the player (A-10 4 km), each takes one opponent, whoever is after the player first;
  in a convoy battle each of them draws one escort away (`convoy.rpp`, `bind()`, role `duel`), the transport stays the player's job (A-10 and a player
  without weapons: theirs). Without opponents they fly beside the player; they go home when hurt, out of fuel or when the player comes in to land.
  `combat.rpp` moves and draws them (`friends()`, `friendly()`, blue marks), nobody is hurt by a friend's missile.
- Button, window, look and the line in the table of the keys are put into the military page by `tools/native/webui.mjs` (`RADIO`): the browser game has no radio.
- Without a window: `python tools/native/test/convoy.py --friends=2:f15`, or a tenth word: `"dodge 6 2 150 hits crossing 0 full fast 2:f15:30"`. On normal two
  of them shoot down about two escorts in three minutes, four of them three to four; the hits on the player drop to a third.
- In the game: `--do=3:support=2-f15,4:here=1` (called, there at once), `--mate=1` (camera beside the first), `--do=2:window=radio`.

## A transport of ours to protect
- Mission "Kargo koruması" (start word `escort`): the player begins behind a friendly C-17 (250 m in front of him, to the left), two escorts of his own kind are there (A-10: F-15). Three waves come
  from different sides, the last one from two sides at once (easy 2-2-3, normal 2-3-4, hard 3-4-5; one less for an A-10). In ordinary flights a transport
  may ask for help as well (`protect(false)`: two waves, one escort; two of five special events, the others are foreign convoys).
- `raid.rpp` (child of `convoy.Convoy`): at 9.5 km they share out the work (`share()`): half of them go for the transport in passes from behind (`storm()`:
  missile, gun, past it and round again), the others take the escorts, first whoever sits behind one of their own; who is followed breaks away.
  `combat.rpp`: `protect()`, `watch()` (waves, end), `carried()` (moves our transport), `allies()`; `duty` = the raid, then `team == duty`; after the
  fight `duty` stays until the transport is 30 km away. Friends (`support.rpp`) fly beside `ward` instead of the player and meet whoever is nearer to it than 13.5 km.
- The transport falls after about four missiles or 240 shells. Undefended it is gone 75-150 s after the first contact. Balance (simple pilot, 16 battles
  each): normal 13 of 16 saved, hard 1, hard with two called F-15 12; with the escorts alone normal 6 of 16.
- The flight begins at the speed of the transport, so with little power. When the first wave comes `watch()` opens the throttle (`power`), unless the
  player has done so; `advise()` tells everybody in a fight who has been too slow for some seconds what to do (three times a flight at most).
- Without a window: `python tools/native/test/convoy.py --raid` (30 battles) or `--raid "defend 2 400 2 37 full"` (plan, level, seconds, escorts, chance).
- In the game: `--from=LTAC:03C:escort`, `--convoy=1 --plea=1 --waves=3` (asks for help after 3 s), `--mate=9` (camera beside the transport), `--do=5:wound=0.3`.

## Linux (Debian)
- rainpack translates the game to C, and that C text is the same for every system. Only what the game asks of Windows is missing on Linux:
  `native/linux/tflinux.c` answers these calls by name (window, keys and mouse through SDL 2, sound, letters with stb_truetype, pictures with
  stb_image, files, sockets, message boxes). **A new `extern "user32" …` in the game needs its function there too**, otherwise linking fails.
- `sh tools/native/linux/csource.sh` makes the C text (`_dbg/linux/c`), `tools/native/linux/build.py` compiles it: on Windows with zig (made for
  glibc 2.31, so Debian 11 and newer), on Linux with the compiler there. `build.sh` does both. Only changed parts are compiled again.
- Fonts: Windows' own may not be passed on, `native/data/fonts` holds free ones of the same widths (table `kinds[]` in tflinux.c).
- File names: Linux tells large from small letters; `TF_SAY=1` reports names that were only found by ignoring that.
- `tools/native/linux/deb.py` writes the packages without any Debian tool (the program asks for the aircraft package made in the same run: new recordings and the
  program that draws them belong together); `t-flight.sh` starts the installed game with the player's own folder
  for settings (`~/.local/share/t-flight`), the data stays in `/usr/share/t-flight`. `tools/native/data.py` unpacks the packages into a working copy.
- A shader text must begin with `#version`: Mesa reads a text without it as GLSL 1.10 (`frame.desktop()` adds it).
- Not there yet: a window for the Vulkan version.

## Windows setup
- `tools/native/setup/pack.py <setup.exe> --map=marmara,guneydogu-anadolu` packs the game behind a small window program (`setup.cs`, `lzma.cs`; C# 5, compiled by the
  `csc.exe` every Windows has, needs nothing installed). Blocks of 16 MB of raw LZMA (`.gz`, `.jpg` and the like as they are), a list, 32 bytes at the
  end. 6.7 GB become 1.4 GB; several threads unpack it in about a minute. `CACHE=folder` keeps packed blocks, so that a second package takes a minute.
- **GitHub takes files below 2 GB**, so the map comes in three parts: Marmara and Güneydoğu Anadolu in the setup (Ege until 1 January, too big since the F-16), the rest of Turkey
  (`node tools/earth/pack_regions.mjs --out … --join Turkiye=ege,akdeniz,ic-anadolu,karadeniz,dogu-anadolu`) and Greece as ordinary region
  zips. The setup looks for `T-Flight-Earth-*.zip` beside itself, in the downloads and on the desktop; when a map square is in several files, the newest counts.
- It installs into `%LOCALAPPDATA%\Programs\T-Flight-Rpp` without an administrator, never deletes anything there (the player's settings in
  `native/data/cache` stay), and writes `kurulum.txt`: a second run only adds what is missing. The game finds its data relative to the folder it is started
  in, so the shortcut needs that working folder, and Turkish letters in the path do no harm.
- Tests: `--quiet --dir=… --maps=… --log=…` without a window, `--nolink` without shortcuts, `--shot=file.png --state=ready|work|done|bad` pictures of the
  window, `--few=40` in pack.py makes a small package. The first start of a new setup takes half a minute: Windows looks through the whole file.
- `tools/native/portable.py` still makes a zip that is only unpacked.

## Tools
- `tools/native/build/`: `check.sh` type check, `win.sh test|release` builds, `env.sh` finds rainpack 0.10.3 and gcc. The scripts below in `_dbg`
  are the older ones of the laptop on which the game was written; `_dbg` is not in the repository.
- `. _dbg/rpp/env.sh` puts `rainpack.exe` 0.10.3 and gcc (WinLibs, portable) on the PATH of that shell only.
- `bash _dbg/tw/ty.sh game.rpp 40` type check; `RPP_O=-O0 bash _dbg/tw/b.sh next` test program (4-9 min; `VK=1` in front: Vulkan);
  `bash _dbg/tw/shipnow.sh` release (12-25 min, compiled in four parts, needs 3-5 GB of memory; `VK=1`: Vulkan) into `_dbg/ship/`.
- The test mouse of every page and flight: `--clicks=t:x:y` (click at t seconds), `t:x:y:dx:dy` (pull), `t:x:y:w-5` (turn the wheel, five notches down).
- `bash _dbg/tw/four.sh "name|seconds|every|words" …` test flights in hidden windows, pictures in `_dbg/out/<name>/`;
  `bash _dbg/tw/pair.sh "…"` the same flight with OpenGL and Vulkan, compared point by point; `bash _dbg/tw/race.sh "words"` their pace.
- `native/src/lands.rpp`: the automatic landing of all 20 civil types without pictures, one line each (sink rate, place, loads on the legs). Build
  `rainpack build lands.rpp` in `native/src` (half a minute), run `native/src/lands.exe [id ...] [--wind=15] [--far] [--fuel=kg] [--talk]` from the
  project folder. Run it after every change of `assist.rpp`, `flight.rpp` or `flight/*.js`. The browser version has the same:
  `node sim/ui/test/lands.mjs <id> ...`. A function in the aircraft data (`flareVs`) does not reach the JSON by itself: `specs.mjs` turns it into numbers.
- Never run `rainpack publish`: it makes the code public.

## Content
- Aircraft and the hall of Istanbul-Atatürk are *recordings* of the browser game: all OpenGL calls of one picture with their data
  (`tools/native/capture.js` → `native/data/frames` → `pack.rpp` → `native/data/packed`). `frame.rpp` plays them back with its own camera;
  `craft.rpp`, `liner.rpp`, `rig.rpp`, `cab.rpp` move the parts.
- Everything else is native: terrain (`land`, `ground`, `photo`, `far`), cities and roads (`city`), trees (`wood`), landmarks (`marks`),
  116 airports (`fields`), sky and sea (`sky`, `air`, `around`, `rain`, `wake`, `spray`), lights, traffic, ground services, fights, carrier, refuelling,
  multiplayer (`room`, `wire`), windows and pages.
- Flight: `flight.rpp` (all aircraft), `fcs.rpp` (military control laws), `systems.rpp`, `small.rpp` (civil systems), `engine.rpp`.
- The flight decks of the civil aircraft are translated from JavaScript by `tools/native/port/*.cjs`; the generated files
  (`*deck.rpp`, `*displays.rpp`, `*cockpit.rpp` of the airliners, `sf50displays`, `sr22displays`, `g120tpdisplays`, `checks*.rpp`) are never
  edited by hand.
- The first line of every file in `native/src` says what it is.

## A new military aircraft, step by step
1. Browser side (`docs/FIGHTER_BRIEF.md`): model, cockpit, flight data `flight/<id>.js`, office `sim/f22/<id>cockpit.js`.
2. `node tools/native/specs.mjs` (flight data), recording (`tools/native/capture.js`, on the laptop `bash _dbg/tw/air.sh <id>`), `pack.rpp`
   (`native/data/frames` → `native/data/packed`; before it `python -I tools/native/trim.py <id>`: empties the unused parts of sheets of 4096 points, for the
   size of the zip), `soft.py <id>` (labels). The glass of the HUD is recorded as seen from `pilotEye`: record again after moving the eye.
3. `jets.rpp` (entry), `<id>.rpp` (body and office) and its display pages, `warlist.rpp` (start check list), `room.rpp`, `loose.mjs` (single classes).
   `nose` and `settle` of the entry are the attitude and the throttle of the start "3 NM final": `node tools/native/test/finals.mjs <id>:<approach in m/s>`
   finds them, else it drops or floats as soon as the player has it. The head-up display has one style per family in `hud.rpp` and `sim/f22/hudstyles.js`
   (`us`, `ru`, `viper` …); the F-16's glass is narrow: scales, weapons and heading stand close together, and for the landing the heading goes up.
   The display is drawn with the painter of the pages into a mask of its own (`paint.rpp` puts how much of a point is covered into the opacity only, so
   `GL_MAX` may be used for the opacity, never for the colours: until 2 January that made all lines three points thick and jagged). Judge it with a view
   angle of 100 degrees as well, `--hudline=1.3` tries thicker lines.
   Aircraft whose bombs hang on racks (`stores.rack`) show bombs only together with the racks (`showStores` in `sim/f22/fighter.js`, `jet.rpp`).
4. Copies for others and for the pages, in this order after every change of the model: `tools/showbake.mjs <id>` (once more with `FLY=1`),
   `tools/cardthumb.mjs <id>`, `fly.mjs mates <id>`, `show.mjs <id>`, `paints.mjs`, `matecoats.mjs <id>`, `stands.mjs`.
5. Vulkan: run it once with the aircraft, `spirv.mjs`, run it again.
6. Fly every mission of its list one after the other in the same program: `--from=LTAC:03C:fight --leap=LTAC:03C:convoy@3,LTBF:36L:final@6,LGSM:09:escort@9`
   (`--leap` = the page's "Uçuşa başla" without the page, `@` = seconds since the start), not only each of them from a fresh start: what the first mission did not
   need is missing in the second one. That is how the F-16 ended the program on 2 January (air combat, then ground mission: no bombs had been made). A fighter
   (`mixed` and not `slow`) that gets or gives back its bombs therefore starts the program again, like for another aircraft (`refit` in `game.rpp`).

## After a change of the map or of an airport
In this order; `[tiles]` and `[codes]` = only these, without them everything:
`earth.mjs [tiles]` (ground), `city.mjs [tiles]` (houses, roads, bridges; needs `--max-old-space-size=3500`), `fields.mjs [codes]` (airports; opens Chrome),
`airports.mjs`, `stands.mjs` (which aircraft fits which parking place), `marks.mjs` (landmarks and terminals), `navaids.sh` (radio stations; opens the browser
game), `places.py`, `paves.mjs` (airport plans of the pages), `webui.mjs` (pages). All in `tools/native/`.
`OUT=<folder> node tools/native/webui.mjs` writes the pages somewhere else: `native/data/ui` belongs to the program that is delivered, new pages come together with it.

## The language, as far as this program needs it
- Statically typed; classes are references (counted), `struct`s are values. `float`, `i8`, `u16` … only as fields of a `struct`, behind
  pointers and in lists of whole numbers; lists of decimals are `double[]`.
- Constants `final double X = ...;`; two results: `(double, double) f()`; C functions: `extern "lib" T name(…)`, pointers inside `unsafe { }`.
- Every global variable needs a start value: reading one without it stops the program (`python -I _dbg/tw/globals.py native/src`).
- When `main` returns the program waits for all threads; `game.rpp` therefore ends with `ExitProcess`.
- Compiler 0.10.3: `for … step` loops can hide text constants in -O3 (repaired by `_dbg/rpp_tools/fast/mend.py`); translation time grows
  with the square of the number of function values (`tools/native/loose.mjs`); a function that calls itself from its own function value
  gets a wrong C prototype (copy its parameters into locals first).

## Open
- A setup of its own (now it needs the project folder), then the browser game can retire.
- Passenger bridges that dock, garage of Esenboğa, loaders at the belt; wheels and struts of F-22, B-2, F-117, SR-71.
- Blue Angels F/A-18C (`f18.rpp`, `f18pages.rpp`, since 31 December): formation flight with the other numbers of the team; the paints of Navy and
  Marine squadrons need pylons and missiles.
