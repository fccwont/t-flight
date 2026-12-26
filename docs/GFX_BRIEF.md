# Graphics + world overhaul ("War Thunder-like") — shared brief

User (Turkish) wants the game's graphics "really good, like War Thunder" and the world/map improved. Both pages share
the world: flight.html (civil, sim/main.js) and f22.html (military, sim/f22/main.js) use sim/world/* (World.js, terrain.js,
gen.js, landcover.js, textures.js, scenery.js, airports.js, layout.js, facades.js, sky.js, clouds.js, water.js, lights.js,
rain.js, shaderlib.js) + the post chain in each main.js (EffectComposer, bloom, grade pass with CAS sharpening).
Quality presets exist (settings.quality low/medium/high).

War Thunder look = REALISTIC, not stylised: physically based sky + aerial perspective/haze, believable volumetric-looking
clouds with lit edges and shadows on the ground, detailed terrain from altitude (satellite-like colour variation, fields,
forests as dense tree cover, rock/snow by slope/height, rivers/lakes), sharp textures near, crisp shadows, water with
reflections/fresnel/waves/foam at shores, natural tone mapping and colour (NOT over-saturated / over-graded — the user
explicitly hates the "AI look"; memory feedback-no-ai-look.md), god rays only if subtle, good anti-aliasing, LOD so it
stays smooth.

Rules:
- Keep both pages working with every aircraft (C172, Learjet, 737, An-225, Concorde on flight.html; F-22, B-2, F-117,
  SR-71, A400M, C-17 + carrier on f22.html), the cockpit looks (cockpits bind scene.environment — don't break env maps),
  airports/runways/ILS/navaids/physics ground heights (terrain height functions are used by physics: changing terrain
  shape must keep World.groundAt / terrainHeight consistent with what is drawn), the map UI, weather/time settings.
- Performance: measure draw calls + triangles per frame (renderer.info) and keep the medium preset playable; heavy
  effects go to "high". Headless SwiftShader fps is meaningless — measure calls/tris.
- Assets: CC0 only (Poly Haven, ambientCG — direct downloads, no login); pack sensibly (KTX2/webp, sizes ≤2k), and add
  new asset folders to tools/app/build.py INCLUDE.
- Verify with real-time screenshots via tools/cdpmulti.js, ONE browser at a time, from fixed views (low over airport,
  5,000 ft, 30,000 ft, sunset, night, overcast, over water, cockpit view). DISK: delete each screenshot right after
  viewing; keep max 3 final PNGs per pass in _shots/gfx/; kill orphaned headless chrome you started; no tcdp-* left;
  check `df -h /c` (disk is tight).
- Don't ask questions. Report ≤ 200 words: what changed, before/after impression, draw calls/tris before→after,
  presets, what's left. Be honest.
