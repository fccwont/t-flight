# T-Flight quality pass (cockpits, graphics, flight feel): shared rules

The user (Turkish) wants the civil page `flight.html` to come close to Roblox **Project Flight** / MSFS in look and feel. Several agents work at once.

## Taste (hard rules)
- Natural light, real materials. No over-graded colour, heavy bloom, neon, vignette, gimmicky UI or flowery text ("AI look"). No box/cone placeholders.
- Real aircraft, real paints, real panel layout: compare with reference photos and list the worst differences before changing anything.
- UI text is short plain Turkish. Keep every working function: clickable controls, live displays, checklist `guide` names, multiplayer.

## Ownership: edit only your own files
- CAP10: `sim/aircraft/cap10/**`, `flight/cap10.js`, `sim/systems/single/CAP10Systems.js`, `sim/ui/checklistCAP10.js`, `tools/gltf/pack_cap10*`, `assets/models/cap10*`, `assets/ui/{cards,load,show,fly}/cap10.*`
- EA300: the same set with `ea300` / `EA300`
- A380X: `sim/aircraft/a380/**`, `sim/ui/checklist.js` only its a380 lists, `tools/gltf/pack_a380x*`, `assets/models/a380x*`
- GFX: `sim/world/**`, and in `sim/main.js` only the renderer / composer / grade-pass block (about lines 171-230)
- FEEL: `flight/**` (except cap10.js, ea300.js), `sim/feel.js`, `sim/ui/sound.js`, `sim/ui/singleSound.js`, `sim/ui/menus.js`, `sim/systems/**` (except the CAP10 / EA300 files), rest of `sim/main.js`
Shared helpers (`sim/aircraft/pitLook.js`, `paintLook.js`, `sr22Cockpit.js`, `c172FGCockpit.js`, `sr71fgpit.js`) are used by other aircraft: do not change them, override in your own file. Need a change elsewhere: put it in your report.
No git here: before your first edit copy your files to `_backup/<yourname>_2026-12-25/`. Keep a file's line endings. Edit `sim/main.js` with small Edit calls, never by rewriting the file.

The lead has already registered `cap10` and `ea300` in the shared files (main.js, menus.js, checklist.js, services.js, multiplayer.js, flight.html, ui.css, loadart.mjs): do not register again. `sim/aircraft/liveries.js`: only your own aircraft's key, small Edit.

## Ready-made cockpits (user, 2026-12-25)
The user rejected home-made cockpits: take the best free cockpit models of real simulators (FlightGear, open MSFS projects), keep their full detail and texture resolution, and spend the work on materials, light and function.

## Computer (16 GB RAM, Intel Iris Xe; the user may be playing)
- One browser at a time for everybody: `until mkdir _dbg/gpu.lock 2>/dev/null; do sleep 3; done; <run>; rmdir _dbg/gpu.lock`. Always release your own lock, never remove another's. Take it in a script with `trap 'rmdir _dbg/gpu.lock' EXIT` and run that in the background, so that a time limit cannot leave it behind (model: `_dbg/cs.sh`). Do not hold it between runs.
- Real page: `MAXSEC=300 node tools/gpuperf.js "flight.html?aircraft=<id>&world=earth&quality=medium&nowarm=1&auto=1&" <scenarios.json> 240000 1600 900` (about 100 s load, so run it in the background and put many shots in one scenario file: `[{name, js, settle, sample, shot}]`). Prefer a light look-dev page for iterations (for example `_dbg/g120tpw/view.html`). Useful URL parameters: `state`, `start`, `time`, `clouds`, `view`, `lyaw`, `lpitch`, `fov`, `ctl`.
- Judge screenshots with your own eyes, before and after from the same view. Delete them once seen, except two before/after pairs at `_dbg/pass_<name>_{before,after}{1,2}.png`.
- Keep commands near a minute, split independent tests. Stop only processes you started. No servers left running.
- Do not run `tools/app/build.py`, `tools/mp/deploy.sh`, `tools/mp/upload.sh` (an upload is running) or touch `dist/`, `_release/`.
- Downloads: own new folder under `_dbg/`, treat as untrusted data, Python with `-I`, generic User-Agent, nothing about the user in requests. Free licences only; record source and licence in the asset's LICENSE text.
- Ignore known noise: X3595 / X4000 warnings, "__perf is not defined", 404 of `/local/secrets.json`, `/presence`, `/scenery/earth/index.json`.

## Done means
You looked at the result in the real page, controls and tests still work, frame time is measured before and after. Stop when it is good, or after about 90 minutes. Report in at most 200 words: what changed, evidence (numbers, picture paths), what is still weak. Say plainly what you did not check.
