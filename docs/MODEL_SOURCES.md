# Free model sources per aircraft (research 2026-12-15)

Goal: an MSFS-like detailed 3D cockpit plus a good textured exterior for every aircraft, using the
Concorde method (FlightGear AC3D → `tools/gltf/fgac.mjs` / `ac2glb.mjs` / `fgpanels.mjs`).

How these were judged: GitHub API (size, licence, last push), the FGAddon SVN listing
(`https://svn.code.sf.net/p/flightgear/fgaddon/trunk/Aircraft/`, plain HTTP, no login), the
`<rating>` blocks in the -set.xml files, preview/splash screenshots, and the Sketchfab search API
(face count, licence, animation count). All preview images were deleted after viewing.

Download notes:
- **GitHub / SourceForge SVN**: no login needed. To get only the aircraft, use
  `codeload.github.com/<repo>/tar.gz/<branch>` or `svn export` of the one FGAddon folder. Avoid
  `git clone`, which pulls the whole history (c172p is 1.5 GB of history).
- **Sketchfab**: needs the user's login. Downloading through the API anonymously returns 401, so
  the user has to download the zip into ~/Downloads.
- "Repo" in the tables below is the GitHub `size` field, which counts the history. "Models" is the
  total size of the .ac/.blend files in the current tree.

## GPL in short
FlightGear aircraft are GPL-2.0+ (C-17 is GPL-3.0). We may convert them and ship the result in our
installer, but these rules apply:
1. The converted data stays GPL. Ship a LICENSE file for it, as `concorde_pit-LICENSE.txt` already
   does.
2. Point to the source (a URL is fine for non-commercial distribution; commercial distribution must
   offer the source itself).
3. Once a GPL asset is bundled, the T-Engine code and assets as a whole are arguably a GPL
   "combined work". This is fine for a free school/hobby release. It is a problem if T-Engine is
   ever sold closed-source, unless the GPL assets are kept as separate, swappable data packs.

Other licences:
- CC-BY: credit the author. Commercial use is allowed.
- CC-BY-NC(-SA): no commercial use. The current B-2 already uses this.
- "Sketchfab Standard" (current SR-71): use is allowed, but the files cannot be redistributed
  as-is. A converted GLB inside the app is OK.

Warning: several Sketchfab "free" military models are ripped game assets. Signs are an identical
face count across many uploaders (for example the F-117 at 267,107 faces is the same model under
several names, one labelled "War Thunder") and VTX_car's NC-SA "ultra detailed" C-17. Treat their
licence as **unknown / do not use**.

---

## Cessna 172SP
Current: Sketchfab "Cessna172", KOG_THORNS (CC-BY, 311k faces, has an interior), plus our own
clickable cockpit / KAP140 and c172Look.js.
**Done 2026-12-15:** c172p imported (tools/gltf/pack_c172pit.mjs -> assets/models/c172_pit.glb, GPL): steam C172P
cabin + the whole c172-common.ac airframe, which is now also the exterior (the procedural one only once damaged).
sim/aircraft/c172/c172FGCockpit.js + c172Props.js; our KAP 140 in the FG slot; ?cockpit=model = the old interior.

| Role | Source | Author | Licence | Format / quality | Animated | Login |
|---|---|---|---|---|---|---|
| **Cockpit (best)** | github.com/c172p-team/c172p, folder `Models/Interior/Panel/c172sp-panel/` | c172p team (official FG default aircraft) | GPL-2.0 | AC3D plus **Blender sources** (`dev/blender/c172sp-interior.blend`). c172sp-interior.ac is 4.9 MB. 167 MB of models in total. | Yes: every switch, knob, yoke, trim, fuel selector, door, window and 3D gauge needle, with property bindings | No (repo 1.5 GB history; take the tarball) |
| Exterior (best) | same repo | c172p team | GPL-2.0 | Very detailed: floats/skis/bush kit, doors, damage states, liveries, normal maps | Yes: gear, flaps, doors, control surfaces | No |
| Alt. exterior + cockpit | Sketchfab "FREE Cessna 172SP" (uid c9cadc2f026946da8cf9715a683739e9) | NLM-Group | CC-BY | 187k faces, Substance 2k PBR, "high detailed interior (also contains cockpit)" | 1 clip | Yes |
| Alt. cockpit | Sketchfab "Buzz's 172 Cockpit" (4c7b0b28…) | Mayor_Awesome_ | CC-BY | 5 M faces, no thumbnail (probably a scan); far too heavy | No | Yes |

Compared with what we have: c172p is the most complete free GA cockpit there is. It is functional
1:1 with the real panel and every control is animated, and our AC3D pipeline already reads the
format. The Blender files make retexturing to PBR easy. Expect a **large gain** for the cockpit.
For the exterior, KOG_THORNS vs c172p is roughly level. NLM's PBR model looks the most "MSFS",
but its cockpit is unverified (NLM's F-22 cockpit turned out to be empty).

## Grob G 120TP (2026-12-25)
No usable free model was found (FGAddon has the G 115, a different airframe). Own procedural model:
`tools/gltf/make_g120tp.mjs` (exterior, `g120tp/paint.py` for the three schemes) and `make_g120tppit.mjs`
(cabin). Dimensions from the type certificate data sheet EASA.A.565 / UK.TC.A.00138; shape measured on
published photographs, which are not redistributed.

## Cirrus SR22 (2026-12-25)
FlightGear Cirrus-SR22 by Emmanuel Baranger (helijah), GPL-2.0-or-later, FGAddon: exterior, cabin, "Perspective" panel and
seats, converted by `tools/gltf/pack_sr22.mjs` into `assets/models/sr22.glb` and `sr22_pit.glb` (span corrected to 11.68 m).
Own: PFD / MFD pages, standby horizon, CAPS handle, parking brake; the canopy is the one of the SF50.

## Piper PA-18-150 Super Cub (2026-12-25)
FlightGear J3Cub, its variant PA-18, by David Megginson, Jim Wilson, Don Lavelle, Erik Hofman, Anders Gidenstam, Gilberto Agostinho,
Wayne Bragg and the c172p team, GPL-3.0, FGAddon: exterior, cabin, panel, instruments and radios, converted by `tools/gltf/pack_pa18*.mjs`
into `assets/models/pa18.glb` and `pa18_pit.glb`. Paints of `assets/liveries/pa18/` carried over from the FlightGear Piper-PA-18 (Brett
Harrison, Emmanuel Baranger, GPL-2.0-or-later). Own: gauge faces, panel lettering and placards, cowling unwrap, baked cabin light.

## Grob G 115E Tutor (2026-12-25)
FlightGear Grob-G115 by Emmanuel Baranger (helijah) and Jon Stockill, GPL-2.0-or-later, FGAddon: exterior, VT Aerospace / RAF paint,
cabin, panel and instruments, converted by `tools/gltf/pack_g115.mjs` into `assets/models/g115.glb` and `g115_pit.glb`. The paint is
redrawn at 4096 px with the registration G-BYVZ that belongs to the tail code VZ. Own: propeller blades, rudder pedals, harness,
GPS pages, warning lamps, flight model.

## Beechcraft Baron 58 (2026-12-25)
FlightGear B58-Baron by Adrian Fernandez Gomez (GPL-2.0): exterior, cabin and gauges, converted by
`tools/gltf/pack_b58.mjs` into `assets/models/b58.glb` and `b58_pit.glb`. Own additions: feathering blade and cowl
flap animation, KAP 140, GPS pages, fuel selector handles, parking brake handle, load / volt meter pointers.

## Beechcraft King Air 350 (2026-12-25)
FlightGear Beechcraft King Air by Emmanuel Baranger (helijah), GPL-2.0-or-later, FGAddon: exterior, converted by
`tools/gltf/pack_b350.mjs` into `assets/models/b350.glb`. Flight deck, cabin and instruments since 2026-12-26: FlightGear
KingAir-350 (repository of C-FWES; SM, D-ECHO, Lesbof, Bomber, it0uchpods, GabrielYV, IAHM-COL, JWocky, C-FWES; GPL-2.0-or-later,
the repository carries the GPL-3.0 text), pilots' seats from Baranger's King Air, wood Poly Haven (CC0):
`tools/gltf/pack_b350pit.mjs` -> `b350_pit.glb`. The model is a B300 (King Air 350), not
the C90 its directory suggests. Repaints Air Inuit and Wheels Up by Gary Brown (N-SCOT), in `assets/liveries/b350/`. Own: plain
white factory paint, propeller disc, map pages of the centre display, KAP 140, parking brake handle, some switch labels.

## Cessna 402C (2026-12-25, cockpit 2026-12-26)
Exterior: FlightGear Cessna 421 Golden Eagle by Emmanuel Baranger (helijah), GPL-2.0-or-later, changed to a 402C by
`tools/gltf/pack_c402.mjs`. Cockpit and cabin: FlightGear Cessna 310 (https://github.com/TheFGFSEagle/c310-family; magnetic-eagle,
ysopflying, chad3006 and contributors, GPL-3.0), radios, HSI and attitude indicator from the Cessna 421 (GPL-2.0-or-later):
`tools/gltf/pack_c402pit.mjs` -> `c402_pit.glb`.

## Learjet 35A
Current: Sketchfab mudkipz321 (CC-BY, 2.69 M faces, 1 clip) with its own dash kept, plus our
lj35Cockpit / lj35Interior / baked AO.

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| Exterior + cockpit (keep) | the current mudkipz321 model | mudkipz321 | CC-BY | Highest-poly free Learjet; full dash and cabin | 1 clip | already have |
| Alt. | github.com/FGMEMBERS-NONGPL/Learjet2 (Learjet 35 by XSAINT) | XSAINT | **CC BY-NC-SA** | 3 MB of AC, simple 2D-ish instruments | Some | No (4.8 MB) |
| Alt. (different type) | Sketchfab "Bombardier Learjet 45" (6dff41e3…) | KarimFatatry | CC-BY | 917k faces | No | Yes |

Compared with what we have: there is nothing better for free, and FGAddon has no Learjet 35. **Keep
the current model.** The remaining gain is a material/geometry polish pass only.

## Boeing 737-800
2026-12-21: the default exterior is now the FlightGear 737-800YV (assets/models/b737fg.glb, tools/gltf/pack_b737fg.mjs,
sim/aircraft/b737/B737FgAircraft.js) so the real FG airline repaints apply (THY, AJet/AnadoluJet, Pegasus, SunExpress,
Corendon: assets/liveries/, sim/aircraft/liveries.js); the MAX 8 below stays on `?b737model=max` (house colours only).

Previously: exterior is Dlourine's 737 MAX 8 (CC-BY). Cockpit is hakai315's "Boeing 737-800 Cockpit"
(CC-BY, 1.75 M faces, 87 MB GLB, about 400 click zones). The user said "737 iyi olmuş bırak"
("the 737 turned out well, leave it").

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| Cockpit (keep) | the current hakai315 model | hakai315 | CC-BY | The most photoreal free 737 deck | No (we added the animation) | already have |
| Alt. cockpit + exterior | github.com/YV3399/737-800YV | YV3399 team (lineage: Culp / Adams / Cunningham / Soitanen) | GPL-2.0 | FG's best airliner. Full deck (overhead 7.7 MB AC, pedestal, MCP, CDU, canvas DUs), cabin, ground services. Visuals are mid (flat textures). | Yes: all switches and doors | No (506 MB repo, 26 MB of models) |
| Alt. exterior (real -800, not a MAX) | Sketchfab "B737-800 Model" (6cbe3804…) | hakai315 | CC-BY | 239k faces; same author as our cockpit | No | Yes |

Compared with what we have: 737-800YV has the systems and animation logic but looks worse than
hakai315. Its use would be as a reference for switch names and positions, not as a replacement.
One small mismatch: our exterior is a MAX 8 while the cockpit is an -800, and hakai315's -800 would
fix that. **Low priority.**

## Antonov An-225 Mriya
Current: Giallovero exterior (CC-BY, 9 clips, untextured, shader livery) and a procedural,
photo-matched cockpit (an225Cockpit/Dense/Detail).
**2026-12-16: imported** — HerbyW's main panel + lower centre panel and their 3D instruments (no seats / overhead /
side walls / engineer deck / toy throttle box: the procedural ones are closer to the photos) -> assets/models/an225_pit.glb
(ac2glb.mjs --entry Models/Interior/Panel/panel.xml --keepbox, SGI .rgb -> png via tools/gltf/sgi2png.mjs), driven by
sim/aircraft/an225/an225FGDeck.js; ?an225pit=proc brings back the procedural main panel.

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| **Cockpit (best)** | github.com/HerbyW/AN-225-Mrija, `Models/Interior/Panel/panel-225-m.ac` plus about 60 instrument sub-models (ai, bano, gear-control, throttlebox225, windcompass…) | HerbyW (2015, last push 2020) | GPL-2.0 | Full 3D Soviet-style panel: real round-gauge layout, 6-lever throttle box, gear control unit. Mid-poly with simple textures. | Yes: needles, levers, switches | No (55 MB repo, 9.8 MB of models) |
| Alt. cockpit | FGAddon `AN-225/` (Lee Elliott, beta) | Lee Elliott | GPL | Older. Only `Panels/` (a 2D panel), no 3D interior folder. | – | No |
| Exterior (keep) | the current Giallovero model | Giallovero | CC-BY | Best rigged one; FG's AN225 exterior is clearly worse | 9 clips | already have |
| Alt. exterior | Sketchfab "Antonov AN-225" (6157ff15…) | ioai25312 (KOG_THORNS) | CC-BY | 99.6k faces, textured | No | Yes |

Compared with what we have: HerbyW's panel is a real instrument-for-instrument An-225 deck. Our
procedural one is only matched to photos. Converting is a **good gain for moderate work**, because
it is the same AC3D/XML pipeline as the Concorde.

## Concorde (done)
Exterior: thomas333 (CC-BY). Cockpit: BAWV12/Concorde FG (GPL), already imported. FGAddon also has
`Concorde/` (rating cockpit 2, model 4); the BAWV12 fork is the better one. No action needed.

## F-22A Raptor
**Done 2026-12-25 (cockpit, pilot):** Grinnelli Designs F-22A Raptor (DCS mod, Joseph Grinnelli),
https://github.com/grinnellidesigns/f-22a, **GPL-3.0-or-later**: `tools/gltf/pack_f22x.mjs`, `pack_f22pilot.mjs` ->
`assets/models/f22x_*.glb`, wiring `sim/f22/f22xpit.js`, HUD `hud.js` + `vfont.js`, screens `f22pages.js`. Outside stays NLM-Group (CC-BY-4.0).

Current: NLM "F22 Raptor FREE" (CC-BY, 87k faces, 1 clip, gear/bays). Its cockpit was empty, so
ours is procedural (cockpit.js / cockpitParts.js plus live MFDs).

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| Cockpit | github.com/racerretrocoder/Flightgear-F-22A-Raptor, `Models/Interior/protocp.ac` (10.8 MB) | racerretrocoder (FGUK lineage), pushed 2026-12-15 | GPL-2.0 | Correct layout (ICP, 6 displays, HUD), but flat, dark and untextured in the screenshots | Yes (stick, displays, canvas MFDs) | No (521 MB repo, 77 MB of models) |
| Alt. cockpit | github.com/MonotoneDevelopment/F-22, `Models/Interior/newcockpit.ac` (5.7 MB) | remix of the FGUK F-22 | GPL-2.0 | Similar | Yes | No (33 MB) |
| Alt. | FGAddon `Lockheed-Martin-FA-22A-Raptor` (Fracaroli, alpha) | – | GPL | Old; no 3D interior folder | – | No |
| Exterior (keep) | the current NLM model. Sketchfab bohmerang "F-22 Raptor – Fighter Jet – Free" (508de5c4…, CC-BY, 41k faces, 851 likes) is a cleaner but lower-poly alternative. | | | FG exteriors are visibly worse | | |

Compared with what we have: no free source beats our procedural cockpit visually. FG protocp.ac is
only useful as a **layout reference** or for geometry under our materials. **Low gain.**

## F-15C Eagle (2026-12-26)
Outside and cockpit: FlightGear F-15 (FGAddon `Aircraft/F-15`; Richard Harrison, Enrique Laso, Nikolai V. Chr., Joshua Davidson; paints
Enrico Castaldi and others), **GPL-2.0-or-later**. Seat: ACES II of the Grinnelli F-22A (GPL-3.0-or-later). Stick grip: FlightGear F-16
(Nikolai V. Chr., https://github.com/NikolaiVChr/f16, GPL-2.0). Build: `node tools/gltf/pack_jet.mjs f15`,
`node tools/gltf/pack_jetpit.mjs f15 --conv --rays 128`, paints `python -I tools/gltf/jets/liveries.py f15`; settings `tools/gltf/jets/f15.mjs`,
wiring `sim/f22/f15aircraft.js`, `f15cockpit.js` on the shared `fighter.js` / `jetpit.js` / `fgstate.js`. Not usable:
`emretekince/f15hdcockpit` (textures of a commercial game).

## F-14B Tomcat (2026-12-26)
Outside and front cockpit: FlightGear F-14 (Alexis Bory, Enrique Laso, Anders Gidenstam, Richard Harrison and contributors),
https://github.com/Zaretto/f-14b, **GPL-2.0-or-later**. Build: `node tools/gltf/pack_jet.mjs f14`, `node tools/gltf/pack_jetpit.mjs f14`
(light: `bash _dbg/f14/bake.sh 128`), settings `tools/gltf/jets/f14.mjs`; wiring `sim/f22/f14aircraft.js`, `f14cockpit.js`, `flight/f14.js`.

## F/A-18C Hornet, Blue Angels (2026-12-30)
Outside: FlightGear F/A-18C of the FGUK group (StuartC, Mathias Froehlich and contributors; paint of the Blue Angels, number 5, 161959, by Gary Brown),
https://github.com/FGMEMBERS/F-18C, **GPL-2.0**; the pilot is the figure of the FlightGear F-14 (GPL-2.0-or-later). Seat, wheels and lamps repainted, pylons
taken off (the team flies without them). Cockpit: parts of OpenHornet in real size (https://www.OpenHornet.com, "OpenHornet (c) 2015-2023 by OpenHornet"), lettering
from https://github.com/bpdbdc/hornet-vr-trainer, both **CC BY-NC-SA 4.0**: a file and a licence of its own, `assets/models/f18_pit.glb`; displays, keys and gauges
made for T-Flight after the pages of the real aircraft. GPL and CC BY-NC parts must not get into one file.
Build: `node tools/gltf/pack_jet.mjs f18`, `node tools/gltf/jets/f18_src.mjs`, `node tools/gltf/pack_jetpit.mjs f18`; settings `tools/gltf/jets/f18.mjs`,
`f18_pit.mjs` (kit `f18_kit.mjs`; the lettering is marked in the alpha of the picture and shines at night); wiring `sim/f22/f18aircraft.js`, `f18cockpit.js`,
`flight/f18.js`, native `native/src/f18.rpp`, `f18pages.rpp`.

## F-16C Block 50 Fighting Falcon (2027-01-02)
Outside, cockpit and paints: FlightGear F-16 (Erik Hofman, Nikolai V. Chr., J Maverick 16, Richard Harrison, Josh Davidson, Jonathan Redpath, Martien Van Der
Plas, Gary Brown, Enrico Castaldi, Adam Barszczak and contributors), https://github.com/NikolaiVChr/f16, **GPL-2.0**; altimeter from the FlightGear base data
(fgdata, GPL-2.0). No GPL-3.0 part may get into these files (the seat is the one of that model, not the one of the F-22). The popular F-16 of the model
exchanges are mostly taken out of commercial games: not usable. The body is about 5 % shorter than the real one; left as it is.
Build: `node tools/gltf/pack_jet.mjs f16 [--conv]`, `node tools/gltf/pack_jetpit.mjs f16 [--conv]` (with the light about four minutes); settings
`tools/gltf/jets/f16.mjs`. In the source folder the panels of the other versions are taken out by hand: our converter does not know `<condition>` on `<model>`.
Paints: `python -I tools/gltf/jets/f16_liv.py [scheme ...]` -> `assets/skins/f16/` (`<id>.webp` = body, `<id>_l.webp` = markings), all of them paints of that
project: Turkey (191st Filo "Kobra", SoloTürk, "Özgür", 192nd Filo Tiger Meet 2014, Block 50+ 07-1005 and 07-1014), Greece, USAF, aggressors, Poland,
the Netherlands, Belgium.
Wiring: `flight/f16.js` (measured with `_dbg/jets/{cl,to2,touch,settle}.mjs`), `sim/f22/f16aircraft.js`, `f16cockpit.js`, native `native/src/f16.rpp`.
Weapons: 4 AIM-120, 2 AIM-9X, 510 rounds; on the ground mission of the desktop game also six Mk 82 (racks and inner pylons are shown only then).

## A-10A Thunderbolt II "Warthog" (2026-12-31)
Outside and cockpit: FlightGear A-10 (Lee Elliott, Alexis Bory, David Bastien, Pinto (l0k1), Rudolf, JMaverick16, Zorka, SammySkycrafts and
contributors), https://github.com/l0k1/A-10, **GPL-2.0**; altimeter from the FlightGear base data (fgdata, GPL-2.0). No GPL-3.0 part may get into these files.
Build: `node tools/gltf/pack_jet.mjs a10 [--conv]`, `node tools/gltf/pack_jetpit.mjs a10 [--conv] [--keep]` (`--keep` = the light baked last time);
settings and the lettering of the panels (a mask that shines at night) in `tools/gltf/jets/a10.mjs`. Paints: `python -I tools/gltf/jets/a10_liv.py [mi el wr]` ->
`assets/skins/a10/`: 74th FS "Flying Tigers" (FT, from the source), 107th FS "Red Devils" 100 years (MI), 76th TFS "Lizard" (EL), 510th TFS "Lizard" (WR).
Wiring: `flight/a10.js` (measured with `_dbg/jets/{cl,to2,touch,settle}.mjs`), `sim/f22/a10aircraft.js`, `a10cockpit.js`, native `native/src/a10.rpp`.
Weapons: 30 mm gun, two heat-seeking missiles and twelve bombs on one aircraft (`mixed` in `native/src/jets.rpp`).

## Su-35S (2026-12-26)
No free Su-35S was found with a usable licence. Outside, cockpit tub, consoles, seat, stick and throttles: FlightGear Su-27SK (Yanes Bechir,
FGUK team, Sidi Liang and contributors), https://github.com/yanes19/SU-27SK, **GPL-2.0**, changed to the Su-35S after photographs (no canards,
short tail boom, vectoring nozzles, new front panel with two wide displays); settings `tools/gltf/jets/su35.mjs`, `su35_ext.mjs`,
`su35_front.mjs`; wiring `sim/f22/su35aircraft.js`, `su35cockpit.js`, `su35pages.js`, `flight/su35.js`.
**Landing gear since 2026-12-27**: own work after photographs (legs, wheels, brakes, lamps, walls of the bays, insides of the doors, all
textures), `tools/gltf/jets/su35_gear.mjs` + `su35_shape.mjs`; the source had posts and wedges, wheels that came out on top of the wing
while folding and doors whose red insides stayed in place. Photographs only looked at, nothing taken from them: Wikimedia Commons "Sukhoi
Su-35S 07 RED PAS 2013" (among them "10 front landing gear"; Julian Herzog, CC BY 4.0) and a take-off picture (CC BY-SA 4.0). Trial build without touching the game:
`OUT=<file> node tools/gltf/pack_jet.mjs su35`.

## MiG-29 9-12 (2026-12-26)
Outside and cockpit: FlightGear MiG-29 9-12 (Sergey Salov, Enrique Laso Leon, Oleg Ard, FGUK team and contributors),
https://github.com/ShFsn/MiG-29_9-12, **GPL-3.0-or-later**. Settings `tools/gltf/jets/mig29.mjs`; wiring `sim/f22/mig29aircraft.js`,
`mig29cockpit.js`, `flight/mig29.js`.

## B-2A Spirit
Current: bohmerang Sketchfab (CC-BY-NC-SA, 62k faces). **Flight deck since 2026-12-27** (`sim/f22/b2office.js`, `tools/gltf/jets/b2*.mjs`,
notes docs/B2_COCKPIT.md): panels, pedestal and cabin own work after photographs; ACES II seats Grinnelli Designs F-22A (GPL-3.0-or-later);
console panels, pedals, stick masts FlightGear F-15 and grips FlightGear F-16 (GPL-2.0-or-later): `b2_pit.glb`. Throttles of the C-17 by
Delta Simulations (CC BY-NC 4.0) in a file of their own: `b2_levers.glb` (`b2_split.mjs`; GPL and NC parts do not go into one file).

| Role | Source | Licence | Quality |
|---|---|---|---|
| Cockpit | none found. FGAddon `B-2/` (Markus Zojer, alpha) has only `Instruments-3d/` plus .rgb textures; GitHub FGMEMBERS/B-2 is 1.2 MB with no licence. | GPL | Very basic |
| Exterior alt. | Sketchfab "[PBR] B-2 Spirit" (b16592b1…), Immersive3A | CC-BY (commercial OK, unlike the current NC-SA) | 26k faces, PBR |
| Exterior alt. | Sketchfab "B2" (a9be2ca9…), manilov.ap | CC-BY | 82k faces |

Compared with what we have: **keep both.** The only reason to switch the exterior would be to get
rid of the NC licence.

## F-117A Nighthawk
Current: xFORTUNAx "Game-Ready Jet" (CC-BY, 62k faces, per-part nodes). **Cockpit since 2026-12-26** (`sim/f22/f117office.js`,
`tools/gltf/jets/f117*.mjs`, `f117_pit.glb`): own work after the drawings of TO 1F-117A-1A and photographs; ACES II seat, throttle and stick
grip from the Grinnelli Designs F-22A (GPL-3.0-or-later, so the file as a whole).

Drag chute (`assets/models/brakechute.glb`, `tools/gltf/jets/brakechute.mjs`): object "parachute" of the FGAddon `Lockheed-SR71/Models/sr71.ac`
(E. Baranger, GPL-2.0-or-later), scaled to 4.2 m across and coloured black.

| Role | Source | Licence | Quality |
|---|---|---|---|
| Cockpit | none. FGAddon `F-117/` (Gijs de Rooy, alpha, rating cockpit 1) has no interior; racerretrocoder/F-117 (18 MB, no licence) has no interior either. | GPL / none | – |
| Exterior alt. | Sketchfab "Lockheed Martin F-117 'Nighthawk'" (757581…), andertan | CC-BY | 8k faces (low) |
| Avoid | outpiston / VTX_car / KojfDiscord / Jeyhun1985 "F-117" at 267,107 faces | labelled CC-BY, but this is very likely a War Thunder rip | High quality, legally unsafe |

Compared with what we have: **keep.** Any gain has to come from a procedural detail pass on the
existing office.

## SR-71A Blackbird
**Front cockpit since 2026-12-26** (`sim/f22/sr71office.js`, `tools/gltf/jets/sr71*.mjs`, `sr71_office.glb`, notes docs/SR71_COCKPIT.md): own
work after the declassified flight manual SR-71A-1 and photographs; skin of the tub, windshield and canopy from the FlightGear
Lockheed-SR71 (GPL-2.0-or-later). Older state (`?pit=old`):
Current outside: helijah Sketchfab (Sketchfab Standard, 69k faces) with a procedural sr71cockpit. **2026-12-15: the FG
`Lockheed-SR71/Models/Interior/Panel` instruments are imported** (assets/models/sr71_pit.glb, GPL, E. Baranger; SVN
r21914 fetched over HTTP into _dbg/fgsr71; `node tools/gltf/ac2glb.mjs --src _dbg/fgsr71 --entry
Models/Interior/interior.xml --drop '^(interior|panel|seat|radar|handle\d|scrollwheel\w*)\|' --out
assets/models/sr71_pit.glb`). Same frame as the exterior (body = pit + (0, 0.9, -5.25)); the FG gauges replace the
canvas dials (sim/f22/sr71fgpit.js), tub / panel shell / seat / consoles / nav scope / CIP stay ours.

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| **Cockpit (best)** | FGAddon `Lockheed-SR71/` (`Models/Interior/interior.ac` plus `Panel/` and `Seat/`); SVN export | probably helijah / E. Baranger, the same author as our exterior; has COPYING | GPL-2.0 | Real SR-71 front panel: round Mach/KEAS/alt gauges, FDI, centre HSI, ANS scope. Textured gauge faces, mid-poly. Rating cockpit 2, model 4. | Yes: needles and controls | No |
| Alt. cockpit | FGAddon `SR71-BlackBird/` (Gérard Robin / grtux): `SR71-Cockpit-avant.ac` plus `SR71-Cockpit-controles.ac`, A and B (trainer) versions | G. Robin | GPL | Older, includes a 2D panel | Yes | No (FGMEMBERS mirror 11 MB) |
| Exterior | the FG Lockheed-SR71 `sr71.ac` matches our helijah model; the GPL version has gear/surfaces animated in XML | | GPL | | Yes | No |
| Avoid | Sketchfab mgg8 "SR-71A 61-7962 Duxford" (CC0, 186k faces) | | CC0 | "AI-assisted", poor shape | | |

Compared with what we have: the cockpit is a **clear gain for little work** (a small model, and the
same author lineage as our exterior, so scale and axes should line up).

## A400M Atlas
**Done 2026-12-25 (flight deck):** the A380X deck of FlyByWire Simulations (https://github.com/flybywiresim/aircraft-large-files,
**CC BY-NC 4.0**, changed; not endorsed by FlyByWire), same Airbus panel layout, with our eight screens (`a400pages.js`), `sim/f22/a400xcockpit.js`.
Non-commercial: the game has to stay free while this deck is in it.

Current: mgg8 Sketchfab (CC0, 296k faces) with a procedural Airbus deck (a400cockpit.js, 8 live
displays).

| Role | Source | Licence | Quality |
|---|---|---|---|
| Cockpit alt. | github.com/FGMEMBERS/a400m ("FG DEMO" by FGUK, 2019): `Models/Interior/dash3.ac` 0.37 MB, cockpit.ac 0.2 MB, MCP, ECAM switch panel, cargobay.ac | GPL-2.0, 14 MB | Basic demo; weaker than ours |
| Exterior alt. | Sketchfab "Airbus A400M Atlas" (3469fd00…), Spark_Customs | CC-BY | 41k faces |
| Other | patricinocz/X-Plane11-Airbus-A400M-Atlas (MIT, 84 KB) | MIT | Tiny; not a usable model |

Compared with what we have: there is **no better free source**. Keep it and polish procedurally.

## C-17A Globemaster III
**Done 2026-12-25 (flight deck):** Delta Simulations C-17 for MSFS, https://github.com/Delta-Simulations/MSFS-C-17 (code GPLv3,
the original 3D assets **CC BY-NC 4.0**; files under Microsoft's Game Content Usage Rules were NOT used): `tools/gltf/pack_c17x.mjs` ->
`assets/models/c17x_pit.bin`, `c17x_tex.bin`, `sim/f22/c17xcockpit.js`, `c17pages.js`; the old FG deck stays behind `?pit=fg`.
Non-commercial: the game has to stay free while this deck is in it.

Current: Sketchfab "c17 Globemaster with animation" by pilotcandle5470 (CC-BY, 259k faces, 1 clip),
with the A400 deck relocated into it.

| Role | Source | Author | Licence | Quality | Animated | Login |
|---|---|---|---|---|---|---|
| Cockpit (best free) | github.com/FGMEMBERS/C-17 (active fork, last push 2024-04): `Models/Panels/Cockpit/` (C-17-Cockpit.ac 3.5 MB, maindash, pedestal, AP panel, attitude indicator, ENG STBY) | FG C-17 contributors | **GPL-3.0** | Real C-17 layout, but WIP-grade grey textures | Yes | No (197 MB repo, 60 MB of models, mostly payload vehicles) |
| Not usable | github.com/Fire4020/C-17A_Globemaster | DCS mod | unknown | EDM (proprietary DCS format) behind Git LFS | – | – |
| Exterior alt. | Sketchfab "C-17 Globemaster III" (552f8869…), ioai25312 | | CC-BY ("free use for everyone") | 487k faces | No | Yes |
| Exterior alt. | Sketchfab "Lowpoly 1:1 C17A" (5a8a1a57…), WTigerTw | | CC-BY | 13k faces | No | Yes |
| Avoid | VTX_car "C-17A Globemaster III" | | NC-SA, likely ripped | Excellent, but unsafe | | |

Compared with what we have: the FG C-17 deck would at least be a *C-17* deck (HUDs, glareshield
AFCS, 4 throttles) instead of a relocated A400 one. Visually it needs our material pass.
**Medium gain.**
**Done 2026-12-16:** FGMEMBERS/C-17 imported (tools/gltf/pack_c17pit.mjs -> assets/models/c17_pit.glb, GPL-3.0, source
Models/ only in _dbg/fgc17): deck shell, main panel, glareshield AFCS / CNC heads, ADI + ALT/ASI, gear lever, pedestal
(CDUs, throttle quadrant). sim/f22/c17fgdeck.js fits it (FG nose tip = body z -20.3), drives the FG animations from our
sim, maps our live MFD canvases onto the FG screen faces; overhead, HUDs, sticks, annunciators stay procedural.
f22.html?ac=c17&pit=proc = the old procedural deck. Test: _shots/c17pitclick.js (via _shots/c17pit.json).
Polish pass (sim/f22/c17pitParts.js): FG posts slimmed under our bevelled posts, FG overhead strip / seats / glareshield
top / HUD boxes replaced (headliner on the roof line with the overhead flush under it, sculpted sheepskin seats,
crinkle glareshield), shell = creased normals + baked voxel AO + plain paint (FG map dropped), sidewall trim panels;
flap / spoiler levers wired (main.js ctl.flap / ctl.spoiler).

---

## Recommended order (biggest quality gain per hour first)

1. **SR-71 cockpit** ← FGAddon `Lockheed-SR71/Models/Interior` (GPL). A small model, the same
   lineage as our exterior and the existing pipeline: about 2–3 h to a real gauge-for-gauge panel.
2. **C172 cockpit (and optionally exterior)** ← c172p (GPL, Blender sources). The most detailed
   free GA cockpit, with every control animated. Big gain on the default aircraft. About 4–6 h,
   because the click zones have to be rewired to our C172 systems / KAP140.
3. **An-225 cockpit** ← HerbyW/AN-225-Mrija panel-225-m plus its instruments (GPL). Replaces the
   procedural deck with the real layout. About 4 h.
4. **C-17 cockpit** ← FGMEMBERS/C-17 Panels/Cockpit (GPL-3). Gives the C-17 its own deck instead of
   the A400 one, but needs a material pass. About 4–5 h.
5. **737:** optionally swap the exterior to hakai315's real 737-800 (user login, CC-BY). About 2 h;
   only if the user wants it ("leave it" for now).
6. **F-22:** use racerretrocoder protocp.ac as a layout and geometry reference for a detail pass.
   Low gain.
7. **Keep as is (no better free source):** Learjet 35A, B-2, F-117, A400M, Concorde. To lift the
   B-2's non-commercial (NC) restriction, the CC-BY Immersive3A B-2 is the alternative.

Pipeline notes for the FG imports: `svn export` the single folder (or fetch the codeload tarball),
run `tools/gltf/fgac.mjs` + `ac2glb.mjs` (textures to atlas), parse the `<animation>` XML with
`fgpanels.mjs`/`fgProps.js`, then apply our pitLook materials. FG textures are mostly flat diffuse,
so the "MSFS look" comes from our material, light and AO pass, not from the source.

## Airport ground vehicles (FlightGear)
**Done 2026-12-24:** catering, fuel, stairs, belt / container loader, bus, tugs, baggage train, GPU, de-icer, follow-me and
fire engine -> `assets/models/static/gse.bin` + `gse.webp` (tools/gltf/gse_src.mjs, gse_tex.py, pack_gse.mjs; loader
sim/world/earth/fgse.js). Sources: FGAddon 777, 707, 737-300, 767-300, 737-800YV and fgdata, all GPL; credits in
`assets/models/static/gse-LICENSE.txt`. No free TGS livery exists for these models: the "TGS" lettering is our own plain text.

## Military cockpits (2026-12-24)
`f22_pit.glb` (F-22), `f16_parts.glb` (seat, stick and panel parts reused in F-117 / SR-71 / B-2) and `a380_pit.glb` (A380 flight
deck reused in the A400M with our own A400 display pages) come from FlightGear; sources and licences in the matching
`assets/models/*-LICENSE.txt`. The old cockpits are still reachable with `?pit=proc`. Military aircraft stay out of the public build.

## Airport terminals and towers (2026-12-24)
Own work: `tools/earth/landmarks/apt/` (see EARTH_WORLD.md, "Airport terminal models"). Footprints © OpenStreetMap contributors
(ODbL), a few outlines from the X-Plane Scenery Gateway. Photographs were only looked at as reference; none is shipped.
