# Cockpit → "MSFS quality" brief (one aircraft per pass)

User (Turkish, wants X-Plane/MSFS feel) asked to bring every cockpit to MSFS quality. Military first.
You own ONE aircraft's cockpit per pass. Work autonomously, ~75 min wall clock cap, then stop and report.

## What "MSFS quality" means here
- Reads as a real, used office in natural light: correct colours per real photos (gull grey / black crinkle / Boeing
  grey…), PBR roughness breakup (smudges, worn edges on handles/knobs), crisp legible legends, screws/fasteners,
  bevelled panel edges, gaps between sub-panels, contact shadows / AO, glossy display glass with sky reflection,
  canopy-frame & glareshield shadows on the panel, a believable night mode (flood + backlit legends, not neon).
- NOT the "AI look": no over-saturated grading, no glowing gimmicks, no purple prose labels. Natural light, clean.
- Keep every existing function: clickable controls, live displays, ctl callbacks, tests. Don't change flight physics.

## Method (what worked on the 737, see sim/aircraft/b737/b737Look.js)
1. Baseline: screenshots from the pilot eye (straight, left console, right console, night). Headless renders are slow
   (SwiftShader); render ONE page at a time. Fast look-dev pages exist per aircraft (`_shots/pitview.html` F-22,
   `_shots/b2view.html`, `_shots/a400view.html`, …) — prefer them over the full f22.html. Full page:
   `node tools/shot.js "f22.html?ac=<ac>&auto=1&view=cockpit" out.png 120000` (may be blank — then use the view page
   or `node tools/cdpshot.js`, real time). Look at the PNGs yourself.
2. Compare with reference photos (`_dbg/<ac>ref/`, `_dbg/f117ref/`, `_dbg/sr71/ref/`, `_dbg/f22ref/`, `_dbg/b2ref/`;
   if missing, Wikimedia Commons public-domain USAF photos via WebFetch). Write down the 6–10 worst differences.
3. Fix them, biggest visual win first. Tools:
   - `sim/aircraft/pitLook.js` `microSurface(mat, roughNoise, bump, scale)` — object-space roughness breakup + optional
     fine bump. Bump on smooth paint looks like sand: bump only on crinkle/fabric/rubber/carpet. Materials using it
     must set `userData.noWorld = true` (done inside) so the world shader hook doesn't overwrite onBeforeCompile.
   - `sim/f22/cockpitParts.js`: panelTextures (legends, screws, wear, baked AO), crinkleNormal, rbox, knob, guard…
   - Shadows: the cockpit must cast + receive (castShadow on tub/glareshield/frames); sim/f22/main.js shrinks the sun
     shadow box in the cockpit (CAM.shadow) — check it is centred on the cockpit, not the CG, for long aircraft
     (737 needed the box centred on the eye).
   - Display glass: an additive black MeshStandardMaterial plane (roughness ~0.06) just in front of each screen adds
     only the sky/sun reflection (see B737Look.glass).
4. Re-shoot the same views, compare, iterate. Measure draw calls before/after (renderer.info per frame, see memory:
   autoReset off over one rAF); keep the increase small, batch static meshes (sim/f22/lod.js batchStatic).
5. Run that aircraft's existing regression (e.g. `_shots/keytest.js` / `clicktest.js` via cdpshot with `&start=air`,
   `_shots/<ac>test.mjs`) — nothing may break.

## Deliverable
- Code changes in the aircraft's cockpit module(s) (+ shared helpers if needed, without breaking other aircraft).
- `_shots/pit_<ac>_before*.png` and `_shots/pit_<ac>_after*.png` (same views).
- Final message (≤ 200 words): what changed, before/after paths, draw calls before/after, tests run + result,
  anything left ugly. Be honest about what you could not verify.
