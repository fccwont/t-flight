# Earth world (real-world scenery) — design

Status: **phase 2c** — all of Turkey (117 tiles, see "All of Turkey" below; earlier: Marmara + Ankara, 24 tiles) installed and flyable with `flight.html?world=earth`, Istanbul → Bolu → Ankara over real terrain. The
procedural island world stays the default (no `world` parameter).

## Real building plans, aerial photo, destination picker (2026-12-24)

- **Buildings**: `tools/earth/add_msbuildings.mjs` (parse, merge) fills what OSM lacks from Microsoft Global ML Building Footprints
  (2026-11-12, CDLA-Permissive-2.0): 5.8 M OSM + ~22.8 M Microsoft boxes. The 9.3 M invented "generic" boxes of `bake_osm.mjs` are
  dropped wherever Microsoft has data. L / T / U plans become up to 3 boxes. Heights, roofs and facades are ESTIMATED (the data has none).
  Originals: `_backup/osm_2026-12-24/`; merge always starts from there. A new `bake_osm.mjs` run needs a new backup + merge.
- **Aerial layer** (`aerial.js`): close-up photo streamed from the user's Cesium ion account (asset 3830182 Google, `?aerial=bing`), never
  stored or shipped; `?noaerial` = off. Key: `local/secrets.json` (localhost only) or localStorage `cesiumIonToken`.
- **Nereye?** (`sim/ui/goto.js`, F6): destination list / map click, banner with distance, course, turn; names the runway on the ground.
  Shared by flight.html and f22.html. The jets page uses the civil top bar, data strip and flight-config layout since this date;
  Shift+O = autopilot of every jet (`b2ap.js`), steers to the destination.
- **Fixed links** at airports: `tools/earth/landmarks/apt/links.mjs` (spec key `links`), glazed corridors between terminal and gate towers.

## Landmarks and buildings close up (2026-12-24)

Google Photorealistic 3D Tiles have no 3D buildings in Turkey, so both parts below are our own.

**Landmark models.** `tools/earth/landmarks/<name>.mjs` builds a model offline in local metres (x right, y up, -z = heading)
with `kit.mjs` (mesh kit, material ids, sky occlusion by ray casting, packed format) and `parts.mjs` (walls with real window
openings, domes on drums, minarets, flags). `node tools/earth/landmarks/bake.mjs [id…] [--fast]` writes
`scenery/earth/landmarks/<id>.{near,far}.lm.gz`, `catalog.json` and `CREDITS.txt`. Never run two bakes at once (both rewrite
the catalog). Order of models: `models.json`. Runtime: `sim/world/earth/landmarks.js` (`?nolandmarks` switches it off).

* Ten models: Bursa stadium, Ayasofya, Sultanahmet, Galata Kulesi, Kız Kulesi, Anıtkabir, Bursa Ulu Cami, Çamlıca Kulesi,
  Atakule, İzmir Saat Kulesi.
* `meta`: `lat, lon, heading, near` (m, near LOD), `flat` / `flats` (levelled rectangles), `ground` (`center` | `min`), `sea`
  (fixed height for islets), `noRoads` (no OSM streets across the paved square), `flood` (night flood-light colour), `shadowR`;
  exports `clear` (footprint: no OSM buildings, points or trees), `pad` (smaller tree-free ring), `lights`.
* One draw call per LOD; far mesh within 22 km. The near mesh has its own static shadow map, rendered again only when the sun
  moved. All patterns (ashlar, rubble, lead, membrane, seats, pitch, glazing …) are procedural by material id, no textures.
* **Confirmed vs estimated** is listed per model in the catalog. Plans and positions come from OSM, headline dimensions from OSM or
  Wikipedia; storey heights, window counts and ornament were scaled from Wikimedia Commons photos.
* The models ship with the game (`tools/app/build.py` INCLUDE, about 3 MB), not in the region packs: a model appears once the
  pack with its tile is installed.

**Ordinary buildings** (`BLD_COLOR` in `osm.js`, `facades.js`). The instanced OSM boxes stay. The wall shader fits the bays to the
wall length and gives windows a recessed pane (view-ray offset), sun shade in the reveal, sashes, sills, curtains, shop fronts and
signs; it fades to the old averaged look with distance. Within 320 m (integrated GPU) or 600 m of the camera, merged meshes per
96 m block add balconies, eaves, parapets, stair heads, chimneys, solar heaters, tanks, AC units and awnings. The bay rules are the
same integer formulas in GLSL and JS: change both together.
**These are typical Turkish facades, not copies of the real ones.** OSM only gives footprint, height, type and roof; no free data
set has the real facades of ordinary buildings in Turkey, so 1:1 is possible only for the modelled landmarks.

Tree and building shadow casters are switched off above about 300 m, where the near shadow box cannot reach the ground.

**Cost.** In-page A/B on the Iris Xe (1920×1080, render scale fixed at 0.6, old and new state alternated in the same page, GPU ms
per frame, median of 6; the machine was shared with other test browsers, so frame rates are not quoted): Bursa stadium air
28.1 → 29.6, low 20.4 → 21.7; Bursa centre low 23.4 → 24.7; Golden Horn air 27.2 → 26.2, low 18.8 → 18.4; Kızılay air
37.8 → 38.3, low 20.9 → 20.7. The noise is about ±2 ms: no measurable change over Istanbul and Ankara, perhaps +1 ms in Bursa.

## Airport terminal models (2026-12-24)
All 73 airports have their own terminal and control tower, one hand-written spec each (`tools/earth/landmarks/apt/specs1..3.mjs`).
- `aptkit.mjs` = parts kit (roof shapes, facade bands, fins, canopies, skylights, vaults, towers), `bake.mjs [ICAO…] [--fast]` bakes
  `scenery/earth/airports/models/<ICAO>.near|far.lm.gz` + `.json`, `--index` rebuilds `catalog.json`. All 73: ~30 s in 3 processes, 3 MB.
- Frame: `u` 0..1 left to right seen from the apron, `v` 0 landside .. 1 airside; facades `a`, `l`, `s`. `spike` removes jet-bridge
  stubs from an OSM outline, `cut` splits it, `ring` / `bi` replace a missing OSM terminal.
- `est: 1` = no usable photo was found, facade estimated: LTFB LTBP LTAD LTBI LTAG LTBL LTBG LTAH LTAE LTAV LTBW LTBX LTBN LTAO LTBT LTBV.
- Runtime: `Landmarks.loadAirports()` (near mesh with CSM shadows, far mesh beyond); `aptgen.js` skips the generated buildings inside
  the model footprints (`AM`, `inAM`) and docks its jet bridges to the model walls. `?noaptmodels` = old generated terminals.

## Airports of Turkey (2026-12-21)

* **Catalogue** — `node tools/earth/airport_catalog.mjs` writes `scenery/earth/airports/catalog.json`: the shown
  airports (the runtime allow-list; `EARTH_AIRPORTS` in airports.js is only the fallback without a catalogue), Turkish
  names, province (menu grouping), Gateway scenery id, runways and the invented ILS table. 74 airports = every
  Turkish airport with scheduled service (OurAirports `scheduled_service=yes`, large / medium) + LTAF Adana Şakirpaşa,
  LTBA, the big military fields (LTAD, LTAE, LTAG, LTAH, LTBG, LTBI, LTBK, LTBL, LTBT, LTBX) and GA fields (LTAO,
  LTAV, LTBD, LTBN, LTBP, LTBV, LTBW, LTFB). An airport appears as soon as its terrain tile is installed.
* **Ground layouts** — X-Plane Scenery Gateway (recommended scenery per ICAO, `node tools/earth/bake_xpgw.mjs ICAO…`)
  for 70 of them (3.8 MB); no Gateway layout: LTDB Çukurova, LTFO Rize-Artvin, LTBW Hezarfen, LTBP Yalova (OSM
  layout via the generator). Artists / scenery ids: `airports/xp/AUTHORS.txt`, licence `airports/xp/LICENSE.txt`
  (GPL v2+, credit "X-Plane Scenery Gateway contributors"). OSM detail (buildings with heights, towers, car parks…)
  via Overpass (`bake_airports.mjs`, now also takes ICAOs outside the installed tiles) or, when Overpass is down,
  `node tools/earth/bake_airports_pbf.mjs <turkey.osm.pbf>` (same output from a Geofabrik extract, one pass).
  Only the layouts of airports inside the installed tiles are fetched at start (`loadAirportDetails(base, metas)`).
* **Generator rules** — static airliners only at civil airports, only at real stands (Gateway ramp starts / OSM
  parking positions), ~60 % of contact gates / ~35 % of remote stands, type by ICAO stand category, never on
  buildings / runways / other aircraft; a civil airport always has at least one; airline mix per airport (THY at
  LTFM, Pegasus-like at LTFJ, holiday coast LTAI / LTBS / LTFE / LTFG ~50 % foreign, Anatolian fields AJet / Pegasus /
  THY). Ground vehicles only on pavement, never inside an aircraft footprint, turnaround sets only at occupied stands.
  One control tower per airport (two > 1 km apart at large airports; Gateway tower objects first). The player's
  ramp starts (`airports.js pickStartStands`: ≤ 7 narrow-body stands `start='s'`, ≤ 3 wide-body `start='b'`) are kept
  free of static aircraft / vehicles; main.js only offers those. Terminal name boards for every civil airport.
* **Static airliners, 2026-12-22** — `tools/gltf/pack_static_ac.mjs` now also packs the 737-800 (`b737fg.glb`) and
  keeps UVs + a material slot for the livery materials (`liveryMaterials(model)`), so parked aircraft wear the real
  FlightGear repaints from `sim/aircraft/liveries.js` (`getLiveryTexture(model, carrier, material, renderer, { lo })`,
  512 px; one instanced material per model × carrier, slot 0 = baked vertex colour, foreign = default paint). Carrier
  mix per airport (`MIXES` in aptgen.js `_aircraft`): LTFM THY (+AJet / SunExpress), LTFJ Pegasus (+AJet), LTAI / LTBS /
  LTFE / LTFG SunExpress / Corendon / THY, LTBJ SunExpress / AJet / THY / Pegasus, LTAC AJet / THY / Pegasus, elsewhere
  THY / AJet / Pegasus; the carrier picks the narrow-body type (AJet / SunExpress / Corendon → 737). Aircraft sit on the
  pavement top (`minY` of each model + 6 cm), tilted onto the field plane; contact gates are only occupied when a jet
  bridge docks at the L1 door, idle bridges retract clear of parked aircraft. All ground heights in the generator go
  through `_groundView` (pavement → field plane + 5 cm, unloaded tile → field plane); airports build only when every
  tile under them is loaded. Props: no plain-box placeholders (GPU / container boxes dropped), single baggage dollies,
  no stacked / off-pavement vehicles. `_dbg/apts/check.js __aptCheckOne(ICAO)` reports floating / buried aircraft,
  vehicles, props, buried pavement, undocked gates, bridges through aircraft, stacked vehicles (all 0 at release).
* **World choice** — the new-flight menu has "Türkiye (gerçek dünya)" / "Ada (kurgusal)" (reload with `?world=…`, saved
  in `localStorage tflight.world`); Türkiye is the default when `scenery/earth/index.json` lists tiles.
* **ILS (invented, documented in catalog.json)** — every paved runway ≥ 1800 m at a civil airport, both ends
  (160 ILS): ident `I` + ICAO letters 3–4 + runway (`IAI18L` = Antalya 18L, `ICG11` = Trabzon 11), unique;
  frequency from the 40 ILS channels, greedy so that a channel repeats only ≥ ~270 km apart (closest pair LTAC / LTBZ
  108.15), never twice at one airport. Approach lights where the Gateway layout has them. 3° glide path.
* **Menu** — airports grouped by province (sticky headers), search by ICAO / name / province / town; starts grouped
  Park yerleri / Pistler / Yaklaşmalar; the airport diagram draws the real Gateway / OSM pavement.
* **Verify** — `_dbg/apts/check.js` (`__aptCheckAll()` builds every airport in the loaded tiles and counts aircraft on
  grass / runway / buildings / other aircraft, vehicles off pavement / inside aircraft, buildings on pavement, blocked
  ramp starts; `__aptView`, `__aptStandView` camera presets), driven by `tools/gpuperf.js` with `LOG=1`.
  `?earthTiles=N36E030,…` loads tiles that are not yet in index.json (testing during a bake).
* **Lights + decor (2026-12-22, `sim/world/earth/aptdecor.js`)** — night flood-light *pools*: every mast (Gateway
  light objects, generated apron masts, facade floods ahead of uncovered contact stands, high masts on the nose line
  of uncovered remote stands) is painted into the B channel of the airport's grounds mask (`paintPools`); pavement,
  grass (AG_PARS), airliners, GSE / crew and decor add albedo × pool × uNight as emission (`POOL_PARS/POOL_EMIS`) —
  no real lights, replaces the old uniform apron glow. High masts = 3-section pole + ring head + 6 floods (+ red
  obstruction light ≥ 26 m); red obstruction lights on buildings ≥ 22 m / hangars ≥ 16 m; tower = rotating
  white / green beacon + red light. VDGS boards on the facade each contact stand faces (canvas atlas: stand number
  amber when idle; `vdgs(b, place)` from `_aircraft` shows type + OK when docked). Terminal glass at night: per-bay
  random lit / dim / dark, warm or cool. Decor: Gateway fence / wall facades + the aerodrome perimeter (alpha-tested
  chain link, skipped across pavement, water and within 90 m of terminals), jet blast fences (Gateway facades),
  terminal kerb (sidewalk + road strip, taxis, buses, trolley rows, trees) on landside terminal walls, ULD rows at
  cargo terminals without Gateway cargo objects, car parks (bevelled cars, near LOD per 400 m cell via
  onBeforeRender, box LOD for all; Gateway Parking facades + Row_of_Cars objects filled). `check.js` reports
  `decoAc` (kerb vehicles / ULDs / masts inside aircraft) and `dec` = fence pts / blast panels / VDGS / kerb m /
  trees / ULDs / obstruction lights, `mastAc` (masts under parked aircraft; `mast()` records `b.mastFeet`, the
  aircraft `fits()` rejects stands over them). Camera presets for these: `_dbg/gse/appr.js` (`__appr`, `__decCam`).
  Fixed 2026-12-22: the generator's LightSet was offset twice by the airport origin (lights drawn displaced).
* **Ground service equipment + crew (2026-12-22, `sim/world/earth/aptgse.js`)** — procedural GSE (chamfered boxes,
  cylinders, extrusions on one 1024² canvas atlas; rows 0–1 tinted by the instance colour = generic operator paint,
  column 7 glows at night; Turkish / English lettering, no real company marks): towbarless + towbar tugs, belt
  loaders (belt angle to the sill), high-lift catering trucks (scissor lift, box at the door sill), fuel tankers,
  hydrant dispensers, apron buses, baggage tractors + carts with bags, ULD dolly trains (LD3), container loaders,
  GPUs, passenger stairs (height per type), lavatory / water trucks, follow-me car, de-icing trucks, ARFF trucks,
  chocks, cones, pallets. `placeGSE` per served aircraft by type (`AC` table: doors, cargo doors, sills, fuel point,
  gears, engines) and stand state: contact gate *turn* (belt / container loaders + trains, catering at R2 (+R4/R5),
  fuel, lav / water, GPU, loaders, walker), *push* (tug on the nose gear, headset man, wing walkers), *night* (GPU,
  chocks, cones), remote (stairs at L1 + L2, buses, belt loader); arriving gates (~12 % of the empty contact stands):
  marshaller with wands + wing walkers + staged GPU. Gateway ramp objects map to the same models (GPU, containers,
  pallets, dollies, pod / pallet lots, PAX stairs / bus, fire trucks — Fire_Station → 3 ARFF on the free side). Every
  vehicle is an oriented box tested against the aircraft (fuselage, engines, wing / tailplane by clearance height),
  jet bridge rotunda / bogie / tunnel (by floor height), buildings, other vehicles, ramp starts and pavement.
  Crew: one InstancedMesh per airport, ~400-vertex people (hi-vis vest tinted, reflective trousers, ear defenders),
  vertex-animated in the shader (`aAnim`: idle / walk there-and-back / marshaller / wing walker / loader / headset),
  dropped beyond 400 m (CPU-compacted to those within ~430 m every 15 frames). LOD: per-type instanced detail
  meshes within 250 m (cones / chocks 400 m) recomputed by `gseLod` every 15 frames; merged low-detail meshes per
  1200 m cell for everything further out (frustum culled, cells beyond 2.6 km hidden, vertex shader drops vehicles
  drawn detailed) — LTFM ≈ 1200 vehicles, 156 k far triangles, ~350 crew. Beacon lenses glow from the atlas at
  night; blinking light points only on pushback tugs + marshaller wands (hundreds of points cost ~7 ms on the Iris
  Xe). Measured (gpuperf 1920×1080 Auto, Iris Xe): LTFM gate close-up 34.6 fps, apron overview 43, night apron 33,
  night approach 31. The static 777-9 LOD0 (pack_static_ac.mjs) now keeps the attribute-simplified mesh up to 2× the
  budget instead of the mangled sloppy fallback. `check.js` adds `gse`, `gseOff`, `crew` and uses `gseStack` for `vehStack`; camera presets
  `_dbg/apt/cam.js __gseView(icao, 'turn'|'push'|'remote'|'night', k, side)`, `__crewView(icao, mode)`; model gallery
  `_dbg/gse/gallery.html?k=belt@2.0,cater@3.4,…&crew=1`.

## All of Turkey + scenery packs (2026-12-21/22)

* **Tiles**: 117 1°×1° tiles = every tile containing Turkish land (Natural Earth 10 m admin-0 polygon, incl. Gökçeada /
  Bozcaada, the Sinop / Kırklareli slivers in N42 and Hatay N35E035–E036; Cyprus not included), N35–N42 × E025–E044.
  Baked with the same tools: `bake.mjs --noindex --cache DIR` in 2-column strips (west → east, one worker),
  `bake_photo.py` per tile (2–3 workers), `bake_osm.mjs --pbf … --keep` per strip (1–2 workers, one shared Geofabrik
  pbf, deleted at the end). `index.json` only lists tiles that have tile.json + photo + osm (written by the driver
  after each job). The machine had little free commit memory, so bake_photo.py now grades each WMTS tile as it arrives
  and cuts the 256 detail sub-tiles one by one (peak ~1 GB instead of ~2.5 GB); bake.mjs keeps ≤ 7 DEMs.
* **Photo colour = one global grade** (`bake_photo.py grade()`, `photo.grade = 'g1'` in tile.json): fixed haze floor /
  gain (Marmara average), fixed white balance, mild desaturation of bright dry ground, luminance curve 0.63·L^0.78.
  It is a per-pixel function, so neighbouring tiles match exactly (no orange Anatolia / blue sea tiles); `photo.js`
  skips its per-tile `_balance` for g1 tiles. All 117 tiles (incl. the old 24) are g1.
* **Runtime for a country-sized region**: the floating origin is put at the start position (`?start=` airport, else
  the Bosphorus), rounded to 0.25°; the region height texture (water depth / shore foam / cloud ray stop) is a
  6×5-tile window (512 px per tile) that follows the aircraft (`_regionWindow`) instead of 10240×4096 for all of
  Turkey.

* **Verified (2026-12-22, Iris Xe headless, 1600×900)**: camera flight LTBA → Antalya → Kapadokya → Van, 1590 km at
  1500 m/s (`_dbg/earth_flytest.js`): no installed tile missing within 25 km of the camera, avg frame 24 ms, 12
  frames > 1 s (1.0–1.8 s at tile / airport arrivals, one 7.7 s near Antalya — at real speeds these are rarer but the
  Antalya one should be profiled: likely the LTAI airport generator), JS heap oscillates 0.5–1.6 GB without growth,
  ~425 textures steady. Packs-only install (no index.json; Marmara + Karadeniz packs) loads 34 tiles. Sizes: tiles
  2.2–38 MB (N37E040 the largest), 2.43 GB total.

### Scenery packs (distribution)

`node tools/earth/pack_regions.mjs [--list] [--only marmara,ege] [--out dist/earth]` zips the finished tiles into seven
regional packs (stored zip, files are already compressed; each < 1 GB for the itch.io web uploader):
`T-Engine-Earth-{Marmara,Ege,Akdeniz,IcAnadolu,Karadeniz,DoguAnadolu,GuneydoguAnadolu}.zip` + `dist/earth/manifest.json`.
Tile → region is a rule on the tile's SW corner (`regionOf`, roughly the official region borders). Each zip holds the
tile folders, `packs/<id>.json` (tile list) and `packs/<id>-CREDITS.txt`. The script also writes
`scenery/earth/packs.json` (list of all packs), which ships with the game (`tools/app/build.py` copies it and
`scenery/earth/airports/`). Runtime (`tiles.js TileSet.index`): installed tiles = `index.json` (developer tree) ∪ the
tiles of every `packs/<id>.json` found; any subset works, missing tiles are open sea.

**Installing a pack (players)**: download the region zip(s) from the itch.io page and unzip each into the game's
`scenery/earth/` folder — `app/scenery/earth/` in the portable / installed app (next to `packs.json`), so that the
tile folders (`N41E028`, …) and `packs/` land directly in it. Restart the game and choose the Earth world
(`flight.html?world=earth`). Removing a pack = delete its tile folders and its `packs/<id>.json`.

## Ankara extension (2026-12-19)

* Added 14 tiles: N39E026–E033, N40E031–E033, N41E031–E033 (Kütahya/Eskişehir, Bolu, Düzce, Zonguldak/Black Sea
  coast, Ankara, Polatlı). 12–31 MB per tile, ~350 MB. Bake ~55 min (DEM/WorldCover/OurAirports 11 min, photo 2 min
  per tile in parallel, OSM 5.5 + 17.5 min in two bbox groups to keep memory down).
* New airports: LTAC Esenboğa (03L/21R, 03R/21L), LTAE Akıncı, LTAD Etimesgut, LTAB Güvercinlik, LTBY Anadolu,
  LTBI / LTBN / LTBZ, LTAV, LTAS Zonguldak, LTAL Kastamonu, LTBF, LTFD, LGMT… LTAC ILS (synthetic, invented like the
  others): IAC03 03L 109.70, IAC21 21R 109.90, IAC03 03R 111.50, IAC21 21L 108.90 (idents collide: the 5-char
  ident cuts L/R — airports.js), 3° GS. Region now has 52 ILS ends but only 40 synthetic frequencies (17 shared).
* Baker changes: `bake.mjs --cache DIR` (private raw cache for parallel bakes); a runway without end coordinates is
  dropped when the airport has located runways (OurAirports LTAC "03C/21C" sat at the reference point);
  `bake_photo.py` grades in float32 row bands (same result, ~20× less peak RAM). N41E031 (mostly sea → the per-tile
  stretch over-brightened land) was scaled ×0.66/0.69/0.64 afterwards to match its neighbours.
* Verified (Iris Xe, 1080p): Bolu → Ankara 137 km at 500 m/s: no tile missing within 25 km, p50 29 ms, max frame
  499 ms (no hitch > 1 s), seam height steps equal to in-tile steps; LTAC 03R start on the ground (AGL 1.23 m);
  ILS 03L + approach assist autoland: touchdown, rollout, stop on the runway; Ankara 3000 ft AGL 31.6 fps.
  Open: Central-Anatolia photo looks too orange (per-tile dark-object stretch on dry tiles), per-tile colour seams.

## Phase 2a (photo layer, OpenStreetMap, streaming)

* **Photo base layer** — `tools/earth/bake_photo.py [TILE…]` (Python + Pillow + numpy) fetches EOX WMTS
  `s2cloudless-2017` (EPSG:4326, level 13, ~10 m/px; the 2016/2017 editions are **CC-BY 4.0**, later ones are
  CC BY-NC-SA and must not be used), de-hazes it (per-channel dark-object subtraction) and writes
  `photo/ov.jpg` (2048², whole tile) + `photo/d_<row>_<col>.jpg` (16×16 sub-tiles, 512² with a 1 px border,
  8160 px/°). ~1.5 min per tile, 4–17 MB per tile. Runtime `sim/world/earth/photo.js`: the overview is a per-tile
  texture; detail sub-tiles within ~11 km stream into one shared `DataArrayTexture` (36 slots on Iris Xe, per-layer mip
  chains from `createImageBitmap` resizes, raw `texSubImage3D`) addressed by a per-tile 16×16 indirection texture.
  The terrain shader (`terrain.js`, `photoAt`) uses the photo as base colour (grade: gain / saturation / contrast /
  warmth uniform), with the procedural grass detail as a luminance modulation up close; sea = water plane, lakes keep
  the procedural lake shading.
* **OSM** — `tools/earth/bake_osm.mjs` (no deps; `pbf.mjs` = minimal PBF reader) reads the Geofabrik Turkey extract in
  two passes (multipolygon relations, then nodes in the box + ways), deletes the pbf afterwards (`--keep` keeps it) and
  writes `osm.bin.gz` per tile: lines (roads by class + width, rail, tram, rivers/canals, taxiways; bridges kept whole,
  others clipped to 1/16° cells), buildings as oriented boxes (min-area OBB of the hull; height from
  `height` / `building:levels`, else size + land use + built density; roof hipped / gabled / flat / dome; wall + roof
  palette) in 64×64 cells, footprints for big irregular buildings, aprons, POIs (minarets, towers, lighthouses, chimneys,
  masts, stands). Generic buildings fill WorldCover built-up cells without OSM buildings (aligned to the nearest road).
  OSM land use (forest, farmland, residential, parks, water, scrub, rock…) is folded into `landcover.u8.gz`.
  `tile.json.osmAirports[ICAO]` holds aprons / taxiways / stands near each airport (Marmara: 13.8 min bake, 46 MB).
* **Runtime** `sim/world/earth/osm.js` (`EarthOsm`): road ribbons draped on the terrain, widened to ≥ 1 px far away and
  faded by coverage (major classes to 16–24 km, minor to 3.5–6 km), markings, rail sleepers, rivers; bridges with deck
  profile (water run → 62–66 m clearance + suspension towers / cables for spans > 700 m, piers elsewhere); buildings
  as instanced unit boxes (`InstancedBufferGeometry`, shader-placed, flat-shaded, procedural windows, lit windows at
  night, height fade at the range edge, far cells draw only the biggest), extruded footprints, mosque domes +
  minarets, Galata tower; street lights (LightSet points) and road glow at night. Built per cell within a per-frame
  budget; trees (`Trees` from the island world, unbounded) on the tile tree fraction, kept off roads / buildings.
* **Breakwaters and piers** (2026-12-27): `tools/earth/bake_moles.py` turns the OSM outlines (`man_made=breakwater / groyne / pier`,
  query in `tools/earth/moles.overpassql`) into `sim/world/earth/molesData.js` (3500 parts, 190 KB, part of the game, not of the
  region zips). `moles.js`: `moleCells()` takes the thin land cells below them out of a tile's land cover while it is loaded,
  `Moles` builds rock slopes with a concrete crest, wooden piers on posts and concrete quays per road cell within 13 km.
* **Shore** (2026-12-27): the ground mesh carries a mark `aSea` (points in the sea and up to two points inland), so water painted on
  the last triangles before a steep shore is lit as sea, not as a lake. River lines end where the ground is water already
  (`EarthTile.waterMix`), breaking waves need open sea around them.
* **Airports**: OSM aprons + taxiways replace the generated airside (flattened to the field plane; 4 m paved mask for
  `groundAt`), ramp starts at OSM `aeroway=parking_position` stands (nose away from the taxiway).
* **Streaming**: tiles within 60 km of the camera are loaded (start hint = `?start=` airport / Bosphorus), unloaded
  beyond 105 km; late tiles adopt their neighbours' edges (`stitchTile`), are flattened per tile, and join the LOD.
  Terrain chunks are 128×128 cells (fewer draw calls). Iris Xe: no far shadow cascade in the earth world.
* **Measured** (gpuperf, Iris Xe, 1920×1080 Auto): Bosphorus 3000 ft 36 fps, Golden Horn 3000 ft 29.5 fps avg
  (p50 32 ms, streaming hitches while flying), night over Istanbul 32 fps, LTFM 41 fps, Edirne 41 fps.
* **Left**: worker-thread cell building (hitches), terrain draw-call merging, higher-res imagery near airports,
  OSM coastline polygons, landmark models (Hagia Sophia / Blue Mosque as real meshes, Maiden's Tower), overview for
  unloaded tiles on the map.

## Phase 2b — airport generator (detailed OSM airports)

* **Bake** — `node tools/earth/bake_airports.mjs [ICAO…] [--date ICAO=YYYY-MM-DD] [--force]` queries the Overpass API
  (retries / mirror rotation; the public servers are often busy) per airport: aerodrome boundary, runways (centre line,
  width, surface, displaced-threshold parts), taxiways / taxilanes (centre line + width), aprons (with holes), stands
  (parking positions as points or lead-in lines; gates), holding positions, buildings (terminal / hangar / tower /
  car park / other, height / levels / min_height), jet bridges, car parks, fences, grass, roads →
  `scenery/earth/airports/<ICAO>.json.gz` (20–140 kB) + `index.json`. **LTBA uses the 2018-10-01 OSM state** (attic
  query): the 17/35 runways were removed after the 2019 closure, the 2017 photo and the real-world reference show the
  working airport. All 11 Marmara airports are baked.
* **Runways** — `airports.js detailRunways`: OSM ways grouped by designator, ends = farthest points incl. displaced
  parts, displaced length per end, published threshold elevations kept where OurAirports has the runway (LTBA:
  05/23, 17L/35R, 17R/35L; LTFM: 6; LTFJ: 2). AirportBuilder draws them (shader markings + lights + ALS/PAPI/ILS);
  new: displaced-threshold arrows + bar, concrete runways (slabs, joints) — only for earth runways (`r.disp`).
* **Generator** — `sim/world/earth/aptgen.js` (`AirportGen`), built within 22 km of the camera, dropped beyond 32 km
  (LTFM ~1.1 s, LTBA ~0.5 s): taxiway ribbons with miter joins, round caps and **junction fillets** (taxiway–taxiway
  and taxiway–runway), 7.5 m paved shoulders on wide taxiways, aprons / taxilanes (concrete, 5 m slab grid on the
  airport axis), car parks; one pavement shader (asphalt patches, cracks, centre staining; concrete slabs, joints,
  stains; wet look; flood-lit aprons at night). **Markings** are AA line geometry (fwidth): taxiway centre lines,
  double edge lines where the outside is unpaved (2 m paved raster test), runway holding positions pattern A (OSM
  nodes, else computed at 90 / 75 m from the runway centre line) + ILS pattern B 60 m behind, stand lead-in lines, stop
  bars, white wingtip lines between parallel stands. **Buildings**: OSM footprints extruded (terminal glass curtain
  walls with mullions + lit concourse at night, hangar cladding + doors on the apron side, offices with ribbon
  windows, car-park decks), rooftop plant, control tower model (OSM position, else beside the biggest terminal),
  jet bridges (OSM, else generated from the L1 door of aircraft at contact stands to the nearest terminal wall),
  apron flood-light masts. **Static airliners** — `assets/models/static/airliners.bin`
  (`tools/gltf/pack_static_ac.mjs`: a320 / b779 / a380 / b744 flattened, one colour per part, meshoptimizer LODs
  ~5–8 k / ~0.7–1 k triangles, instanced, LOD switch at 700 m, hidden beyond 14 km) at the stands (type by stand
  spacing) and on a parking lattice on aprons away from stands; GSE (tug, belt loader, catering, fuel truck) as small
  instanced models; cars on the car parks. Night: green taxiway centre / blue edge lights, mast lights, tower beacon.
* **Grounds** — a 1024² mask per airport (R = aerodrome boundary, faded beyond ~400 m from pavement so big military /
  farm boundaries keep the photo; G = paved underlay) drives `agGround` in the terrain shader (2 slots = nearest built
  airports): mown grass with 12 m stripes on the main runway axis, patchy tone, tinted 15 % by the photo; WorldCover
  ponds inside are suppressed. **LTFM** uses the whole boundary and no photo tint (2017 imagery = construction site).
  `osm.js` skips its own buildings / aprons / taxiways / airside service roads inside detailed airports; no trees inside.
* **X-Plane Scenery Gateway (primary ground source where available)** — `node tools/earth/bake_xpgw.mjs
  [ICAO[=sceneryId]…]` downloads community layouts (GPL v2+, credit "X-Plane Scenery Gateway contributors",
  `scenery/earth/airports/xp/LICENSE.txt`, flight.html credits): apt.dat 1200 rows 100 (runways: ends, width,
  surface, displaced thresholds, markings, ALS), 110–116 pavement polygons (Bézier edges flattened, holes), 120 lines
  + line / light codes on pavement edges, 130 boundary, 19 windsocks, 20 signs, 21 PAPI, 1300/1301 ramp starts, DSF
  OBJECTs and facade polygons (terminal kit, jetways, hangars) → `airports/xp/<ICAO>.json.gz`. Scenery ids: LTBA
  83544 (2021, still 3 runways; the 2025 upload is the closed airport), LTFM 105504, LTFJ 108112, LTAC 110310.
  Runtime (`aptgen.js _xpGround/_xpLights/_xpSigns/_xpObjects`, `airports.js xpRunways`): XP pavement replaces the
  OSM ribbons / aprons, apt.dat line types → line shader (1 centre, 2 broken, 3 edge, 4 hold A, 5 other hold, 6 ILS
  hold, 7 ILS boundary, 8/9 widely broken, 20–22 white; 51+ with black border; hold lines oriented dashed-side to the
  runway), light codes 101–108 → green / blue / amber / red point lights, real signs (text syntax {@Y}{@L}{@R}{@B},
  arrows, {@@} back face), ramp starts → stands (ICAO category → aircraft size) + ramp start positions, windsocks,
  DSF ramp equipment → our GSE instances, light masts, hangar boxes, control towers; facades → buildings (OSM
  footprints under them are skipped), jetway facades → jet bridges. OSM stays the source for everything else.
* **Verify** — `_dbg/apt/` camera tooling: `window.__aptCam(lat, lon, alt|−agl, tlat, tlon, talt|−agl, fov)` via
  `window.__camHook`; `?noaptgen` disables the generator for A/B timing. Measured (gpuperf, Iris Xe, Auto): LTFM
  overview 36 fps (39 without), LTFM low 40.5 (41.3), LTBA aerial 40–45, LTBA runway 42, LTBA apron 37 fps.
* **Not done / honest gaps**: building façades are procedural boxes (no roof shapes, no signage), no apron vehicles
  moving, stand numbers not painted, runway-exit lead-on lines and blast-pad chevrons missing, the user-photo match is
  layout-level (same runways / taxiways / aprons / terminal positions), not photographic.

## 1. Idea

The Earth is cut into **1°×1° scenery tiles** (X-Plane style), named by their south-west corner: `N41E028`
covers 41–42°N, 28–29°E. The user installs the regions they want; the sim flies wherever tiles exist and shows open
sea elsewhere. Positions and heights are real (1:1); the *look* comes from our own terrain shader driven by real
land cover (fields, forests, towns, water, beaches, rock/snow by height and slope) — no satellite photos.

## 2. Tile format (`scenery/earth/<TILE>/`, version 1)

| file | content | size (Marmara avg) |
|---|---|---|
| `tile.json` | metadata, elevation encoding, airports + runways, navaids, source credits | 2–30 kB |
| `elev.u16.gz` | **elevation**: 2049×2049 samples, corner-inclusive grid (row 0 = north edge, col 0 = west edge), ~54 m N-S / ~41 m E-W at 41°N. `uint16 = (h + 500) * 5` (0.2 m steps, −500…12 607 m), row-wise delta, gzip | 0.6–3.7 MB |
| `landcover.u8.gz` | **land cover**: 2048×2048 cells (pixel-is-area), 5 planar uint8 fraction planes 0–255: tree, built, crop, water, dry (shrub/bare/grass mix) | 0.6–2.8 MB |

`scenery/earth/index.json` lists the installed tiles (`{ version, tiles: [...], bytes }`).

**Elevation processing (baker).** Copernicus GLO-30 is a *surface* model (buildings, canopy). The baker samples it
bilinearly and, where the land cover says forest or built-up, blends towards a 3×3 minimum filter (≈90 m) to strip
most roof / canopy height. Water cells (WorldCover water fraction > 0.5): sea (DEM < 1.5 m) gets a fake bathymetry
from a chamfer distance-to-shore transform (−1.5 m at the coast, ~−30 m in the Bosphorus, ≤ −72 m); lakes keep their
flat DEM level. Land is clamped to ≥ 0.6 m so the sea plane never floods it.

**Land-cover processing.** ESA WorldCover 10 m classes are accumulated into per-cell fractions (≈6×6 source pixels
per cell): tree (10, 95), built (50), crop (40), water (80, nodata 0, 25 % of wetland 90), dry (shrub 20 ×0.7, bare 60
×1, grass 30 ×0.3). Fractions (not class ids) filter bilinearly, so coastlines and forest edges are sub-texel smooth.

**Airports** (`tile.json.airports`, OurAirports): large / medium / small airports with runways ≥ 1000 ft that are not
closed. Per runway: ends, centre lat/lon, **true heading** (bearing between the end coordinates, else
`le_heading_degT`, else designator×10 + 5.5° variation), length, width, surface class, lighting, **threshold
elevations** and displaced thresholds. Navaids: VOR, VOR-DME/VORTAC, DME/TACAN, NDB with frequency and elevation.

## 3. Runtime (`sim/world/earth/`)

* `geo.js` — **coordinates**. Local plane, east = +x, north = −z (same as the island world), origin (lat0, lon0) =
  centre of the installed region. Scaled plate carrée: `x = R·cos(lat0)·Δlon`, `z = −R·Δlat`. Linear in lon/lat, so
  every tile is an axis-aligned rectangle and grids map with scale + offset only.
* `tiles.js` — `TileSet` / `EarthTile`: fetch + `DecompressionStream('gzip')`, decode, **seam stitching**
  (shared edges of neighbouring tiles averaged), **airport flattening**, LOD min/max pyramid,
  `heightAt(x, z)` using the *same triangle split* as the mesh (a-c-b / b-c-d), `waterAt`, `coverAt`.
* `terrain.js` — material: the island `TERRAIN_COLOR` shader patched by string replacement (a missing anchor throws,
  so shader drift is caught at load): per-tile land texture (RGBA = tree, built, crop, dry → the island's
  forest/urban/farm/dryness channels) + water-fraction texture; procedural street grids per ~2.3 km district with
  roof lots and sun-side shadows (fade to a roofscape tone from altitude); beaches only along real shores; lakes
  shaded as water; real-world alpine / rock / snow lines (1500 / 2250 / 1950 m). `EarthTerrainLOD`: one quadtree root
  per tile, 64×64-cell chunks, 6 levels, **leaf = elevation samples 1:1**, skirts, three.js frustum culling, LRU
  chunk cache, per-frame build budget, far-shadow casting like the island terrain.
* `airports.js` — airport objects in the island format (`layout.js`), so `AirportBuilder` (runway markings,
  designators, PAPI, ALS, edge / centre / taxi lights, buildings, windsocks), `groundAt`, starts, map, radios and the
  approach assist work unchanged. Runways are real; parallel taxiway + connectors + apron + terminal / tower / hangar
  are generated next to the longest runway on a conflict-free side. Real runways slope: a **field plane** is fitted
  through all published threshold elevations (LTFM 62–99 m); terrain is flattened to it, airport groups are tilted
  onto it and their lights lifted. **ILS** are synthesised (OurAirports has none) for paved runways ≥ 1800 m at large /
  medium airports: localiser on both ends, 3° glide slope, DME, unique odd-tenth frequency, ident `I` + ICAO[2..3] +
  runway (marked `synthetic: true`).
* `EarthWorld.js` — `World` subclass: same sky, lights, clouds, rain, haze, environment and per-frame update;
  terrain, sea (existing water shader, re-targeted to a region height texture, 512 px per tile), airports, navaids,
  `terrainHeight`, `groundAt` (paved → runway plane; sea; lakes; built-up = asphalt; steep/bare = dirt), map data,
  air start over the Bosphorus.

**Physics = drawn.** The aircraft always sits on finest-level chunks (LOD distance 0), whose vertices are the tile
samples; `heightAt` interpolates the same triangles. Paved areas return the runway plane (`top` + field-plane
offset), which the runway meshes are drawn on (0.2 m above the flattened terrain, polygon-offset).
Verified: C172 ground roll on LTFM 35L — gear height above ground constant 1.24–1.31 m while the runway drops 4 m.

**Floating origin.** Phase 1 rebases once per session (origin = region centre); a 5°×2° region is ±210 km, float32
vertex positions are chunk-relative (three.js builds model-view in double), physics is double. Phase 2 (larger
regions): when the aircraft is > 100 km from the origin, re-centre on it between frames — shift `fm.pos`, the
camera and all world groups by the integer-metre offset, re-project tile rectangles (the projection is linear, so
it is a re-scale of x by cos(lat0_new)/cos(lat0_old) at most).

**Streaming.** Phase 1 loads every installed tile at start (Marmara: ~25 s cold, 10 tiles). Phase 2: load tiles
within ~130 km of the aircraft (async, tile by tile, re-stitch + flatten on arrival, drop chunks of the affected
edges), unload beyond ~180 km, and keep a 1/16-resolution overview of all installed tiles for the map and the
far horizon.

## Jets page in the Türkiye world (2026-12-24)

* `f22.html?world=earth` (F-22, B-2, F-117, SR-71, A400M, C-17, carrier); same rule and saved choice
  (`localStorage tflight.world`) as flight.html; `island` = Tenby, unchanged. `?base=<ICAO>` / `?cvn=med|black`.
* `sim/f22/earthSites.js` — 11 real air bases as runways (filtered by installed tiles), two carrier stations in open sea
  (> 75 km from land), five invented practice ranges with three sites each on empty land (chosen by
  `tools/earth/mil_ranges.mjs`: no buildings, no towns, no airports, far from borders). Never real places as targets.
* `sim/f22/earthWorld.js` `JetEarthWorld extends EarthWorld` — origin at the chosen start; streaming looks 30–90 s ahead
  along the velocity, two tiles at a time above 350 m/s; coarse backdrop of the whole country (`overview.bin.gz` +
  `far.jpg` from `tools/earth/bake_far.py`) wherever a tile is not loaded, and `terrainHeight` / `groundAt` return that
  same surface there (physics = drawn; 0 / -60 only over open sea); `mapWindow()` = local chart for the MFDs.
* `sim/f22/main.js` `begin()` loads the tiles of the start before (re)starting; another base / carrier station or a start
  > 90 km from the origin reloads the page. The tanker joins from a holding pattern (no taxi route at real bases).

## 4. Budget (Intel Iris Xe, Auto preset)

* GPU: per tile land RGBA 2048² (+mips ≈ 22 MB) + water R8 (≈ 5.6 MB); terrain ~1 M triangles in ~110 chunks;
  ~250 draw calls total.
* CPU memory: heights Float32 16.8 MB + water plane 4.2 MB per tile (the RGBA copy is freed after upload). Marmara
  ≈ 0.5 GB JS heap — the main reason to stream by distance in phase 2 (keep heights as uint16, decode per chunk).
* Measured (tools/gpuperf.js, Iris Xe, 1920×1080, Auto/igpu): LTFM runway C172 cockpit 35 fps, chase 48–52 fps;
  Bosphorus 3000 ft 38.6 fps; SAW approach 37 fps. LOD factor for integrated GPUs: 1.45 (`gfx.earthK` overrides).

## 5. Baker (`tools/earth/bake.mjs`, no dependencies, no logins)

```
node tools/earth/bake.mjs N41E028 N41E029            # explicit tiles
node tools/earth/bake.mjs --bbox 40,26,42,31         # lat0,lon0,lat1,lon1
  --force  rebake existing   --keep  keep the raw cache (_earthcache/)
```

* DEM: `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_<N41_00_E028_00>_DEM/…tif` (whole COG,
  ~19 MB; missing tile = sea). Neighbours in the same job are used for edge samples; otherwise edges clamp and the
  runtime stitches.
* Land cover: `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_<N39E027>_Map.tif`
  (3°×3° COGs, 75 MB) — only the 1° window is read with HTTP range requests (1.5–8 MB per tile).
* OurAirports: `https://davidmegginson.github.io/ourairports-data/{airports,runways,navaids,airport-frequencies}.csv`.
* `tools/earth/tiff.mjs`: minimal GeoTIFF/COG reader (tiled/stripped, DEFLATE/LZW, predictors 2/3).
* The raw cache is deleted after baking. Marmara (10 tiles): ~9 min on the user's connection, 50.3 MB installed
  (1.2–6.5 MB per tile, well under the 15 MB budget — there is room for 4097² elevation / 4096² land cover).

## 6. Install layout

```
scenery/earth/index.json          installed tiles
scenery/earth/N41E028/tile.json   + elev.u16.gz + landcover.u8.gz
```
Phase 2: a scenery manager in the menu lists regions (`regions.json`: name, bbox, size), downloads pre-baked tiles
(or runs the baker through the local server), and updates `index.json`.

## 7. Licences / credits (show in the menu's credits)

* **Copernicus DEM GLO-30**: © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under
  COPERNICUS by the European Union and ESA; free use with attribution.
* **ESA WorldCover 2021 v200**: © ESA WorldCover project / contains modified Copernicus Sentinel data (2021)
  processed by the ESA WorldCover consortium — **CC-BY 4.0** (attribution required).
* **OurAirports**: public domain.
* **Sentinel-2 cloudless 2017** (photo layer): "Sentinel-2 cloudless – https://s2maps.eu by EOX IT Services GmbH
  (Contains modified Copernicus Sentinel data 2017)", **CC-BY 4.0**.
* Phase 2, **OpenStreetMap** (roads, buildings, airport ways): © OpenStreetMap contributors, **ODbL 1.0** —
  attribution + share-alike for the derived database (our baked OSM layers must stay ODbL-licensed).

## 8. Phase 2

1. All of Turkey (N35–N42 × E025–E045, ~90 tiles, ~0.5 GB): distance streaming + uint16 heights + in-flight
   origin rebase (section 3).
2. Scenery manager UI: region list, sizes, download / delete, progress; `?world=earth` as a menu choice.
3. OSM: roads (motorway / primary / secondary ribbons + lights), real coastline polygons, building footprints
   (extruded, LOD'd, instanced generic buildings in built-up cells where OSM is sparse), 3D trees in forest cells.
4. Airport detail from OSM `aeroway=*` (real taxiways, aprons, terminals, gates), real ILS from a navdata source,
   displaced thresholds, per-runway slopes.
5. Bathymetry (GEBCO) instead of the distance-based fake depth; seasonal snow lines.

## Greece (2027-01-01)

* **Tiles**: 43 new ones, N34E024 … N41E026 (list in `scenery/earth/index.json`, now 160 tiles). Ten border tiles that existed before (Rodos, Kos,
  Lesvos, Chios, Evros …) got the streets and houses of the other side. Same sources and same bakers as Turkey; OSM from the Geofabrik extracts of Greece,
  Albania, North Macedonia and Bulgaria, houses missing there from Microsoft's footprints.
* **Look of the houses**: `tools/earth/greek.mjs` (called by `bake_osm.mjs`, or by hand for finished tiles). Region by region: share of clay tiles, of
  whitewashed houses, greatest height on the islands. Whitewash = bit 7 of `f2` in the building record (`wall` = −1 in the shaders: white walls and terrace,
  domes blue). `node tools/earth/greek.mjs` works once per tile (`osm.dress` in `tile.json`); other shares need the undressed file, i.e. `bake_osm.mjs` again.
* **Airports**: 43, all with their own terminal (`tools/earth/landmarks/apt/specs4.mjs`) and layout from the X-Plane Gateway. `bake_xpgw.mjs` writes
  `airports/xp/index.json` only at its very end: after a crash run it with `--index`, otherwise the airports silently fall back to the plain OSM ground.
* **Landmarks**: `akropolis` (rock, Parthenon, Erechtheion, Propylaea, Nike, both theatres, Stoa of Eumenes), `beyaz-kule` (Thessaloniki). The bridge
  Rio–Antirrio is a cable-stayed entry of `SPANS` in `osm.js`.
* **Overview map**: latitude 34–43, longitude 19–45, 3328 × 1152; its extent is read from `overview.json`, never written into code.
* **ILS**: the lists number the Turkish airports first and Greece after them; otherwise new airports would change the frequencies of the old ones.
* **Airlines**: parked aircraft (`GREEK` in `aptgen.js`) and traffic (`sim/world/traffic.js`, `native/src/traffic.rpp`) of airports that start with LG: Aegean and the
  airlines from abroad that really fly there. The Aegean paint of the A320 is our own drawing (`tools/gltf/a320_aegean.py`, `tools/gltf/texels.py`).
* Houses on slopes (`onSlope` in `osm.js`, same rule in `native/src/city.rpp`): their foot stands on the lowest ground below them, the height grows until
  one floor shows on the upper side.
