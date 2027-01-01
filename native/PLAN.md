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

## Linux (Debian)
- rainpack translates the game to C, and that C text is the same for every system. Only what the game asks of Windows is missing on Linux:
  `native/linux/tflinux.c` answers these calls by name (window, keys and mouse through SDL 2, sound, letters with stb_truetype, pictures with
  stb_image, files, sockets, message boxes). **A new `extern "user32" …` in the game needs its function there too**, otherwise linking fails.
- `sh tools/native/linux/csource.sh` makes the C text (`_dbg/linux/c`), `tools/native/linux/build.py` compiles it: on Windows with zig (made for
  glibc 2.31, so Debian 11 and newer), on Linux with the compiler there. `build.sh` does both. Only changed parts are compiled again.
- Fonts: Windows' own may not be passed on, `native/data/fonts` holds free ones of the same widths (table `kinds[]` in tflinux.c).
- File names: Linux tells large from small letters; `TF_SAY=1` reports names that were only found by ignoring that.
- `tools/native/linux/deb.py` writes the packages without any Debian tool; `t-flight.sh` starts the installed game with the player's own folder
  for settings (`~/.local/share/t-flight`), the data stays in `/usr/share/t-flight`. `tools/native/data.py` unpacks the packages into a working copy.
- A shader text must begin with `#version`: Mesa reads a text without it as GLSL 1.10 (`frame.desktop()` adds it).
- Not there yet: a window for the Vulkan version.

## Tools
- `tools/native/build/`: `check.sh` type check, `win.sh test|release` builds, `env.sh` finds rainpack 0.10.3 and gcc. The scripts below in `_dbg`
  are the older ones of the laptop on which the game was written; `_dbg` is not in the repository.
- `. _dbg/rpp/env.sh` puts `rainpack.exe` 0.10.3 and gcc (WinLibs, portable) on the PATH of that shell only.
- `bash _dbg/tw/ty.sh game.rpp 40` type check; `RPP_O=-O0 bash _dbg/tw/b.sh next` test program (4-9 min; `VK=1` in front: Vulkan);
  `bash _dbg/tw/shipnow.sh` release (12-25 min, compiled in four parts, needs 3-5 GB of memory; `VK=1`: Vulkan) into `_dbg/ship/`.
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
   (`native/data/frames` → `native/data/packed`). The glass of the HUD is recorded as seen from `pilotEye`: record again after moving the eye.
3. `jets.rpp` (entry), `<id>.rpp` (body and office) and its display pages, `warlist.rpp` (start check list), `room.rpp`, `loose.mjs` (single classes).
4. Copies for others and for the pages, in this order after every change of the model: `tools/showbake.mjs <id>` (once more with `FLY=1`),
   `tools/cardthumb.mjs <id>`, `fly.mjs mates <id>`, `show.mjs <id>`, `paints.mjs`, `matecoats.mjs <id>`, `stands.mjs`.
5. Vulkan: run it once with the aircraft, `spirv.mjs`, run it again.

## After a change of the map or of an airport
In this order; `[tiles]` and `[codes]` = only these, without them everything:
`earth.mjs [tiles]` (ground), `city.mjs [tiles]` (houses, roads, bridges; needs `--max-old-space-size=3500`), `fields.mjs [codes]` (airports; opens Chrome),
`airports.mjs`, `stands.mjs` (which aircraft fits which parking place), `marks.mjs` (landmarks and terminals), `navaids.sh` (radio stations; opens the browser
game), `places.py`, `paves.mjs` (airport plans of the pages), `webui.mjs` (pages). All in `tools/native/`.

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
