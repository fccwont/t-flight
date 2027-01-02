// T-Flight F-22A Raptor + aircraft carrier: renderer, main loop, input, cameras, carrier ops, warnings, menu.
// Physics: flight/fdm.js with the FS.F22 airframe (flight/f22.js), flown through the FLCS (fcs.js) at 240 Hz with
// thrust vectoring, 2x F119 engines (engine.js), carrier deck / catapult / wires (carrier.js).
// World: ?world=earth = Türkiye (earthWorld.js, bases / carrier stations / ranges in earthSites.js) | island = Tenby archipelago (sim/world).
import * as THREE from 'three';
import { resolveGfx, createRenderer, createComposer, createSharpen, updateBloom, DynRes, trimShadowCasters, LightPin, warmUp, warmViews } from '../world/gfx.js';
import { createSunShafts, createHeatHaze } from '../world/post.js';
import { World } from '../world/World.js';
import { AcViewer } from '../ui/acviewer.js';
import { FCS } from './fcs.js';
import { Engines, MIL } from './engine.js';
import { Carrier } from './carrier.js';
import { JetHud } from './hud.js';
import { JetSound } from './sound.js';
import { F22Aircraft, CREDITS } from './aircraft.js';
import { B2Aircraft, B2CREDITS } from './b2aircraft.js';
import { A400Aircraft, A400CREDITS } from './a400aircraft.js';
import { F117Aircraft, F117CREDITS } from './f117aircraft.js';
import { Combat } from './combat.js';
import { ACLS } from './acls.js';
import { StartChecklist } from './startup.js';
import { B2Autopilot } from './b2ap.js';
import { FlightHud } from '../ui/hud.js';
import { applyIcons } from '../ui/icons.js';
import { GoTo } from '../ui/goto.js';
import { Multiplayer, mpMode } from '../net/multiplayer.js';
import { Refuel } from './aar.js';
import { JetCrash } from './crash.js';
import { JetMap } from './jetmap.js';
import { AutoLOD, batchStatic, dynamicObjects } from './lod.js';
import { pickSites, startPlace } from './earthSites.js';
import { MilPicker } from './milpicker.js';
import { SKINS, paintSkin } from './skins.js';
import { tagParts, pageCabin } from '../aircraft/pageCabin.js';
import { dressPit } from './pitDress.js';
import { standStarts } from '../world/stands.js';
import { FIGHTERS } from './roster.js';

const FS = window.FS;
const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180, KT = 1.94384, FT = 3.28084, NM = 1852, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, r) => x + clamp(t - x, -r, r);
const params = new URLSearchParams(location.search);
// World: same rule and same saved choice as flight.html (sim/main.js): ?world=earth|island, else localStorage
// tflight.world, else Türkiye when its scenery is installed, else the island
const EARTH_TILES = await import('../world/earth/tiles.js').then((m) => m.TileSet.index(new URL('../../scenery/earth/', import.meta.url).href)).then((j) => j?.tiles || []).catch(() => []);
const EARTH_OK = EARTH_TILES.length > 0;
const CATALOG = EARTH_OK ? await fetch(new URL('../../scenery/earth/airports/catalog.json', import.meta.url).href).then((r) => r.json()).then((j) => j.airports || []).catch(() => []) : [];
const EARTH = (() => {
  const w = params.get('world'), saved = localStorage.getItem('tflight.world');
  const v = w === 'earth' || w === 'island' ? w : saved === 'earth' || saved === 'island' ? saved : 'earth';
  return v === 'earth' && EARTH_OK;
})();

const settings = Object.assign({ aircraft: 'f22', state: 'ready', start: 'cat', time: 10.5, clouds: 'few', wind: 22, quality: 'auto', renderScale: 'auto', fpsShow: true, volume: 0.7, combat: 'normal', base: 'LTAG', cvn: 'med' }, JSON.parse(localStorage.getItem('tflight.f22') || '{}'));
// graphics v2 (presets auto/low/medium/high/ultra): the old automatic default 'medium' becomes 'Auto' once
if (!settings.gfxv) { if (settings.quality === 'medium') settings.quality = 'auto'; settings.gfxv = 2; }
for (const k of ['start', 'clouds', 'quality', 'combat', 'state', 'renderScale', 'base', 'rwy', 'stand', 'cvn']) if (params.has(k)) settings[k] = params.get(k);
settings.skins ||= {}; // paint scheme per aircraft (skins.js)
if (params.has('ac')) settings.aircraft = params.get('ac');
if (!['f22', 'b2', 'a400', 'f117', 'sr71', 'c17', ...Object.keys(FIGHTERS)].includes(settings.aircraft)) settings.aircraft = 'f22';
const isB2 = settings.aircraft === 'b2', isA400 = settings.aircraft === 'a400', isF117 = settings.aircraft === 'f117';
const isSR71 = settings.aircraft === 'sr71', isC17 = settings.aircraft === 'c17', isF22 = settings.aircraft === 'f22';
const airlift = isA400 || isC17; // transports: cargo ramp, airdrop + cargo flights
const FTR = FIGHTERS[settings.aircraft] || null, fighter = isF22 || !!FTR, navy = isF22 || !!FTR?.navy; // FTR: fighters on the common base (roster.js)
const land = !navy; // land-based only: no catapult and wires
// aircraft loaded on demand (modules built per aircraft): spec name, module, class / credits exports, camera distances
const NEWAC = {
  sr71: { spec: 'SR71', mod: './sr71aircraft.js', cls: 'SR71Aircraft', credits: 'SR71CREDITS', name: 'SR-71A Blackbird', cam: { chase: 46, chaseUp: 8.5, orbit: 52, orbitMin: 19, lso: 36, flyby: 42, shadow: 5.5 } },
  ...FIGHTERS,
  c17: { spec: 'C17', mod: './c17aircraft.js', cls: 'C17Aircraft', credits: 'C17CREDITS', name: 'C-17A Globemaster III', cam: { chase: 88, chaseUp: 18, orbit: 95, orbitMin: 34, lso: 72, flyby: 78, shadow: 5 } },
}[settings.aircraft] || null;
// starts each aircraft can use (the B-2 and the A400M cannot use the carrier)
const STARTS = { f22: ['fight', 'aar', 'cat', 'deck', 'final3', 'final8', 'air'], b2: ['strike', 'air'], a400: ['airdrop', 'tanker', 'cargo', 'air'], f117: ['strike', 'air'], sr71: ['recon', 'air'], c17: ['airdrop', 'cargo', 'air'], ...Object.fromEntries(Object.entries(FIGHTERS).map(([k, f]) => [k, [...f.starts]])) };
for (const k in STARTS) STARTS[k].push('runway', 'stand', 'rwyfinal'); // any airport with a long enough runway (milpicker.js)
if (settings.start === 'milbase') { settings.start = 'runway'; if (!EARTH) settings.base = 'XMIL'; }
// Türkiye: the chosen airport is the airfield of every land start; missions need an installed range
const SITES = EARTH ? pickSites(EARTH_TILES, settings, CATALOG) : null;
if (EARTH) {
  if (SITES.base) settings.base = SITES.base.id;
  settings.cvn = SITES.site.id;
  for (const k in STARTS) STARTS[k] = STARTS[k].filter((s) => (SITES.range.length || !['strike', 'airdrop', 'recon'].includes(s)) && (SITES.base || !['runway', 'stand', 'rwyfinal', 'cargo', 'aar', 'tanker'].includes(s)));
}
const START0 = { f22: 'cat', b2: 'runway', a400: 'cargo', f117: 'strike', sr71: 'recon', c17: 'cargo', ...Object.fromEntries(Object.entries(FIGHTERS).map(([k, f]) => [k, f.start0])) };
if (!STARTS[settings.aircraft].includes(settings.start)) settings.start = STARTS[settings.aircraft].includes(START0[settings.aircraft]) ? START0[settings.aircraft] : STARTS[settings.aircraft][0];
if (SITES) SITES.navy = navy;
for (const k of ['time', 'wind']) if (params.has(k)) settings[k] = +params.get(k);
const bomber = isB2 || isF117; // bombing game (enemy bases)
const save = () => localStorage.setItem('tflight.f22', JSON.stringify(settings));
const progress = (f, t) => { const pc = Math.round(f * 100) + '%'; $('loading').querySelector('.ld-bar div').style.width = pc; $('ld-pct').textContent = pc; if (t) $('loadtext').textContent = t; };
$('loading').querySelector('.ld-img').style.backgroundImage = `url(assets/ui/load/${settings.aircraft}.jpg)`;
$('load-tag').textContent = { f22: 'F-22A Raptor', b2: 'B-2A Spirit', a400: 'A400M Atlas', f117: 'F-117A Nighthawk', sr71: 'SR-71A Blackbird', c17: 'C-17A Globemaster III', ...(FTR && { [settings.aircraft]: FTR.name }) }[settings.aircraft] + (EARTH ? (/^LG/.test(settings.base || '') && settings.start !== 'cat' ? ' · Yunanistan' : ' · Türkiye') : ' · Tenby Takımadaları');

async function main() {
  // ---------- renderer ----------
  const canvas = $('view');
  const GFX = resolveGfx(settings), q = GFX.tier; // q: world / aircraft quality ('low' | 'medium' | 'high')
  const renderer = createRenderer(canvas, GFX);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, EARTH ? 400000 : 120000);
  scene.add(camera);
  let composer = null, bloom = null, shafts = null, heat = null, sharpen = null;
  {
    if (GFX.heat) heat = createHeatHaze(); // jet exhaust shimmer
    if (GFX.shafts) shafts = createSunShafts(); // subtle sun shafts
    ({ composer, bloom } = createComposer(renderer, scene, camera, GFX, { heat, shafts }));
    composer.addPass((sharpen = createSharpen())); // CAS: crisp when the dynamic resolution upscales
  }
  const syncSharpen = () => sharpen?.sync(renderer, GFX);
  syncSharpen();
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    composer?.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    syncSharpen();
  });

  // ---------- world, carrier, aircraft ----------
  progress(0.02, EARTH ? 'Türkiye sahnesi yükleniyor…' : 'Takımadalar oluşturuluyor…');
  const wopts = { renderer, scene, camera, quality: q, gfx: GFX };
  const world = EARTH ? new (await import('./earthWorld.js')).JetEarthWorld({ ...wopts, place: startPlace(settings.start, SITES) }) : new World(wopts);
  await world.init((f, t) => progress(0.02 + f * 0.55, t));
  // Türkiye: positions of the base, range, carrier station
  let E = null;
  // dep: the chosen airport with its runway end { a, r, ri, end } (settings.base / rwy); milBase: destination of the cargo flight
  let dep = null, milBase = null;
  const pickDep = () => {
    const a = world.airports.find((q) => q.id === settings.base) || (EARTH ? null : longestRunway(world).a);
    if (!a) return null;
    for (let ri = 0; ri < a.runways.length; ri++) { const end = a.runways[ri].ends.indexOf(settings.rwy); if (end >= 0) return { a, r: a.runways[ri], ri, end }; }
    return bestEnd(world, a);
  };
  // cargo flight: Türkiye: the nearest other air base at least 70 km away; islands: Gannet Island (from there: the main airport)
  const cargoTo = (a) => (EARTH ? SITES.bases.map((b) => world.airports.find((q) => q.id === b.id)).filter((q) => q && q !== a)
    .map((q) => ({ q, d: Math.hypot(q.x - a.x, q.z - a.z) })).filter((o) => o.d > 70000).sort((p, n) => p.d - n.d)[0]?.q || null
    : a.id === 'XMIL' ? longestRunway(world).a : world.airports.find((q) => q.id === 'XMIL'));
  if (EARTH) {
    const xz = (p) => world.geo.toXZ(p[0], p[1]);
    world.rangeSites = SITES.range.map(xz);
    E = { cvn: xz([SITES.site.lat, SITES.site.lon]), finalNM: 8, get apt() { return dep?.a; }, get to() { return milBase; }, get rwy() { return dep; } };
    progress(0.57, 'Eğitim sahası yükleniyor…');
    await world.ensure([...world.rangeSites, xz(startPlace(settings.start, SITES))], 6000);
  }
  const setDep = () => { dep = pickDep(); milBase = dep && cargoTo(dep.a); if (dep) { settings.base = dep.a.id; settings.rwy = dep.r.ends[dep.end]; } };
  setDep();
  const mainRwy = () => dep || longestRunway(world);
  const spot = E ? { x: E.cvn[0], z: E.cvn[1], heading: SITES.site.heading } : findCarrierSpot(world);
  const carrier = new Carrier({ scene, renderer, world, quality: q });
  progress(0.6, 'Uçak gemisi yükleniyor…');
  await carrier.load((f, t) => progress(0.6 + f * 0.18, t));
  carrier.place(spot.x, spot.z, spot.heading);
  carrier.buildDeckMap();
  let windDir = (spot.heading - carrier.L.angle + 360) % 360; // wind straight down the angled deck
  const newMod = NEWAC ? await import(NEWAC.mod) : null;
  const fm = new FS.FlightModel(NEWAC ? FS[NEWAC.spec] : isF117 ? FS.F117 : isA400 ? FS.A400 : isB2 ? FS.B2 : FS.F22);
  const spec = fm.spec;
  const fcs = new FCS(fm), eng = new Engines(fm);
  const ap = new B2Autopilot(fm), b2ap = isB2 ? ap : null; if (airlift) Object.assign(ap, { spdMin: isA400 ? 105 : 110, spdMax: isA400 ? 300 : 350 }); // ap: every jet (Shift+O / top bar), flies to the 'Nereye?' destination; // B-2 autopilot / autothrottle (centre stack, Shift+A)
  const AC = NEWAC ? newMod[NEWAC.cls] : isF117 ? F117Aircraft : isA400 ? A400Aircraft : isB2 ? B2Aircraft : F22Aircraft;
  const ac = new AC({ scene, renderer, world, fm, quality: q });
  progress(0.8, NEWAC ? `${NEWAC.name} yükleniyor…` : isF117 ? 'F-117 Nighthawk yükleniyor…' : isA400 ? 'A400M Atlas yükleniyor…' : isB2 ? 'B-2 Spirit yükleniyor…' : 'F-22 yükleniyor…');
  await ac.load((f, t) => progress(0.8 + f * 0.19, t));
  try { paintSkin(ac.root, settings.aircraft, params.get('skin') || settings.skins[settings.aircraft], true); } catch (e) { console.warn('paint scheme', e); }
  try { (await import('./jetLook.js')).applyJetLook(ac, settings.aircraft, { renderer, quality: q }); } catch (e) { console.warn('surfaces', e); }
  $('credits').textContent = (NEWAC ? (newMod[NEWAC.credits] || '') + ' · ' : isF117 ? F117CREDITS + ' · ' : isA400 ? A400CREDITS + ' · ' : isB2 ? B2CREDITS + ' · ' : '') + CREDITS;
  const ACNAME = NEWAC ? NEWAC.name : isF117 ? 'F-117A Nighthawk' : isA400 ? 'A400M Atlas' : isB2 ? 'B-2A Spirit' : 'F-22A Raptor';
  const noBay = !!FTR; // missiles on rails and pylons
  const bayWord = airlift ? 'Kargo rampası' : isSR71 ? 'Sensör bölmesi' : bomber ? 'Bomba yuvaları' : 'Silah yuvaları';
  // camera distances scale with the airframe (B-2: 52 m span)
  const CAM = NEWAC ? NEWAC.cam : isF117 ? { chase: 30, chaseUp: 6.5, orbit: 36, orbitMin: 14, lso: 25, flyby: 28, shadow: 4.5 } : isA400 ? { chase: 72, chaseUp: 15, orbit: 78, orbitMin: 28, lso: 60, flyby: 65, shadow: 5 } : isB2 ? { chase: 62, chaseUp: 13, orbit: 70, orbitMin: 25, lso: 55, flyby: 60, shadow: 7 } : { chase: 26, chaseUp: 5.5, orbit: 32, orbitMin: 12, lso: 22, flyby: 26, shadow: 4 };
  progress(1, 'Hazır');
  // tiny parts stop casting shadows on the cheaper presets; the ship casts into the far shadow cascade (layer 5)
  trimShadowCasters(ac.root, GFX); setTimeout(() => trimShadowCasters(ac.root, GFX), 8000);
  const farCast = () => carrier.root?.traverse((o) => o.layers.enable(5));
  farCast(); setTimeout(farCast, 8000);

  let detentPush = 0, gStrain = 0, gRed = 0, gfxKey = '';
  // clickable cockpit controls -> the same actions as the keys
  if (ac.cockpit) ac.cockpit.ctl = {
    chute: () => chuteKey(), say: (t) => message(t, 1.2), flares: () => combat?.countermeasures(), trim: (d) => { trim = clamp(trim + d * 0.02, -1, 1); },
    // C-17: keys and knobs of the flight control panel under the windscreen (b2ap.js panel())
    afcs: (k, d) => { const t = ap.panel(k, d, fm.instruments(env), fm.controls.throttle, !!goTo.dest); if (t) message(t, /^(alt|hdg|spd|vs)$/.test(k) ? 0.9 : 2.2, /önce|yerde/.test(t) ? 'bad' : undefined); },
    gear: () => toggleGear(), hook: () => toggleHook(), canopy: () => canopyKey(), engine: () => engineKey(),
    battery: () => message(eng.setBattery(!eng.battery), 1.5), apu: () => message(eng.toggleApu(), 2), engineSw: (i) => message(eng.toggleEngine(i), 2),
    parking: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; message(fm.controls.parkingBrake ? 'Park freni ÇEKİLDİ' : 'Park freni bırakıldı', 1.2); },
    bay: () => { bayOpen = !bayOpen; message(`${bayWord} ${bayOpen ? 'AÇIK' : 'KAPALI'}`, 1.2); },
    lights: () => { lights = !lights; message(`Dış ışıklar ${lights ? 'AÇIK' : 'KAPALI'}`, 1); },
    landLight: () => { landLight = !landLight; message(`İniş farı ${landLight ? 'AÇIK' : 'KAPALI'}`, 1); },
    masterArm: (on) => message(`MASTER ARM ${on ? 'ARM' : 'SAFE'}`, 1), apToggle: () => apKey(),
    throttle: (d) => {
      // dragging past the MIL detent into the afterburner needs a deliberate push (like the key's second press)
      let t = clamp(fm.controls.throttle + d, 0, 1);
      if (eng.hasAB && fm.controls.throttle <= MIL + 1e-6 && t > MIL) {
        detentPush += t - MIL; // keep pushing ~5 % past the detent to light the burners
        if (detentPush < 0.05) t = MIL;
      } else if (t < MIL) detentPush = 0;
      fm.controls.throttle = t;
    },
    panelLights: (v) => message(`Panel ışıkları %${Math.round(v * 100)}`, 1),
    // B-2: four levers per crew station; drag = all four (one hand across them), Shift+drag = one engine (eng.split)
    throttleEng: (i, d) => {
      if (b2ap?.at) message(b2ap.toggleAT(), 1.5);
      if (!shift) { ac.cockpit.ctl.throttle(d); return; }
      const t = fm.controls.throttle;
      eng.split[i] = clamp((eng.split[i] || 0) + d, -t, 1 - t);
    },
    syncLevers: () => { eng.split.fill(0); message('Gaz kolları eşitlendi', 1); },
    ap: () => b2ap && message(b2ap.toggle(fm.instruments(env)), 2.5),
    apAT: () => b2ap && message(b2ap.toggleAT(fm.instruments(env), fm.controls.throttle), 2),
    apAlt: (d) => { if (!b2ap?.on) { message('ALT: önce otopilotu aç', 1.2, 'bad'); return; } b2ap.bumpAlt(d); message(`ALT ${b2ap.alt} ft`, 0.8); },
    apHdg: (d) => { if (!b2ap?.on) { message('HDG: önce otopilotu aç', 1.2, 'bad'); return; } b2ap.bumpHdg(d); message(`HDG ${String(b2ap.hdg).padStart(3, '0')}`, 0.8); },
    apSpd: (d) => { if (!b2ap?.at) { message('SPD: önce otomatik gazı aç', 1.2, 'bad'); return; } b2ap.bumpSpd(d); message(`SPD ${b2ap.spd} kt`, 0.8); },
    release: () => { if (!combat) return; const t = releaseKey(); if (t) message(t, 1.5); },
    weaponSel: () => combat && message(combat.cycle(), 1.2),
    // DEP (digital entry panel): typed value -> autopilot target
    apSet: (k, v) => {
      if (!b2ap) return;
      if (k === 'alt' && v >= 1000 && v <= 50000) { b2ap.alt = Math.round(v / 100) * 100; message(`DEP: ALT ${b2ap.alt} ft${b2ap.on ? '' : ' (otopilot kapalı)'}`, 1.5); }
      else if (k === 'hdg' && v >= 0 && v <= 360) { b2ap.hdg = Math.round(v) % 360; message(`DEP: HDG ${String(b2ap.hdg).padStart(3, '0')}${b2ap.on ? '' : ' (otopilot kapalı)'}`, 1.5); }
      else if (k === 'spd' && v >= 150 && v <= 480) { b2ap.spd = Math.round(v); message(`DEP: SPD ${b2ap.spd} kt${b2ap.at ? '' : ' (otomatik gaz kapalı)'}`, 1.5); }
      else message('DEP: geçersiz değer', 1.2, 'bad');
    },
    speedbrake: () => { sbHandle = sbHandle ? 0 : 1; message(`Drag rudder (hava freni) ${sbHandle ? 'AÇIK' : 'KAPALI'}`, 1); },
    // transports (C-17 levers): spoiler lever RET -> 1/2 -> FULL (fm.controls.speedbrake via sbHandle), flap lever
    // UP -> 1/2 -> 3/4 -> FULL (fm.controls.flaps; until first moved the FBW schedules the flaps with the gear)
    spoiler: () => { sbHandle = sbHandle < 0.25 ? 0.5 : sbHandle < 0.75 ? 1 : 0; message(`Spoiler ${sbHandle === 0 ? 'RET' : sbHandle < 1 ? '1/2' : 'FULL'}`, 1); sound.click(); },
    flap: (dir = 0) => { // dir: one notch up / down; without: the next one, after FULL back to UP
      const N = [0, 0.5, 0.75, 1], cur = flapSel ?? fm.controls.flaps ?? 0;
      let i = N.findIndex((n) => n > cur + 0.01); if (dir < 0) { i = N.length - 1; while (i > 0 && N[i] > cur - 0.01) i--; } else if (i < 0) i = dir ? N.length - 1 : 0; if (N[i] === flapSel) return;
      flapSel = N[i]; fm.controls.flaps = flapSel;
      message(`Flap ${['UP', '1/2', '3/4', 'FULL'][i]}`, 1); sound.click();
    },
  };
  // bombers: nothing leaves the bay while the MASTER ARM switch is on SAFE (both aircraft start on ARM)
  const safe = () => bomber && !!ac.cockpit && !ac.cockpit.state.masterArm;
  function releaseKey() {
    if (safe()) return `MASTER ARM SAFE — ${isB2 ? 'orta paneldeki WEAPONS bölümünde' : 'sol ekranın altındaki'} MASTER ARM şalterini ARM yap`;
    return combat.fire();
  }
  const hud = new JetHud($('jhud'));
  const sound = new JetSound();
  sound.volume = settings.volume;
  // arcade game layer (invented weapons): F-22 air combat with bandits / B-2 bombing of enemy bases
  const combat = new Combat({ scene, world, fm, ac, camera, renderer, sound, settings, canvas: $('combat'), bomber, airlift, recon: isSR71 });
  if (bomber) progress(0.99, 'Düşman üsleri kuruluyor…');
  if (airlift) progress(0.99, 'İkmal bölgeleri kuruluyor…');
  if (isSR71) progress(0.99, 'Keşif hedefleri ve SAM bataryaları kuruluyor…');
  await combat.init();
  let mp = null; // multiplayer (military room)
  if (mpMode() === 'mil') mp = new Multiplayer({ room: 'mil', scene, camera, renderer, world, ac: settings.aircraft, skin: settings.skins?.[settings.aircraft] || 'default', combat,
    self: () => ({ pos: fm.pos, q: fm.q, vel: fm.vel, h: spec.restHeight, onGround: fm.onGround, crashed: !!fm.crashed, paused, gear: fm.gearPos ?? 1, ab: eng.ab }),
    // (the wind direction stays each player's own: down the runway or deck of the start)
    env: { get: () => ({ time: settings.time, clouds: settings.clouds, wind: settings.wind }), set: (e) => { $('opt-time').value = e.time; $('opt-wind').value = e.wind; for (const id of ['opt-time', 'opt-wind']) $(id).dispatchEvent(new Event('input', { bubbles: true })); document.querySelector(`#opt-clouds [data-v="${e.clouds}"]`)?.click(); } } });
  // air-to-air refuelling game: F-22 behind a computer-flown A400M tanker / A400M tanker for computer-flown F-22s
  const aar = !(isF22 || isA400) ? null : new Refuel({ scene, world, renderer, fm, ac, eng, sound, quality: q, mode: isA400 ? 'tanker' : 'receiver' });
  const aarPlace = () => { if (aar && E?.apt) aar.place = { x: E.apt.x, z: E.apt.z }; };
  aarPlace();
  aar?.load().catch((e) => console.warn('refuelling partner not loaded:', e));
  // crash physics visuals: break-up into debris bodies, fireball, burning wreck, sparks / dust / skid marks
  const crash = new JetCrash({ scene, world, fm, ac, quality: q });
  const map = new JetMap($('map'), world);
  // automatic LOD: meshes smaller than ~2 px on screen are not drawn
  const lod = new AutoLOD({ scene, camera, renderer });
  // cockpits put together in the page: baked daylight, if it was worked out (tools/gltf/pagecabin.mjs); ?nocabin / ?nobatch: for that tool
  const pageLit = ['f117', 'b2', 'sr71'].includes(settings.aircraft) && ac.cockpit?.group && !ac.cockpit.noBatch; if (pageLit) tagParts(ac.cockpit.group);
  const cabFile = pageLit && !params.has('nocabin') ? await fetch(new URL(`../../assets/models/${settings.aircraft}_cabin.bin`, import.meta.url).href, { method: 'HEAD' }).then((r) => r.ok, () => false) : false;
  if (ac.cockpit?.group && !ac.cockpit.noDress && params.get('dress') !== '0') { const p = ac.cockpit.group.position, e = CAM.eye || ac.cockpit.eye || [0, 0, 0], v = e.isVector3 ? e : new THREE.Vector3(...e); console.log('cockpit materials:', dressPit(ac.cockpit, [v.x - p.x, v.y - p.y, v.z - p.z], cabFile ? { ...ac.cockpit.dressOpts, low: 1 } : ac.cockpit.dressOpts), 'eye', v.toArray().join(' '), 'group', p.toArray().join(' ')); }
  // cockpit: merge the static meshes that share a material (hundreds of draw calls -> a few dozen)
  const pageCab = cabFile ? await pageCabin(ac.cockpit.group, new URL(`../../assets/models/${settings.aircraft}_cabin.bin`, import.meta.url).href, { gain: 3, soft: 0.5, ...ac.cockpit.cabin }) : null;
  if (pageCab) { for (const e of ac.cockpit._envMats || []) if (pageCab.mats.has(e[0])) e[1] = 1; ac.cockpit.cab = pageCab; console.log('baked cockpit light:', JSON.stringify(pageCab.count)); }
  if (ac.cockpit?.group && !ac.cockpit.noBatch && !params.has('nobatch')) { const b = batchStatic(ac.cockpit.group, dynamicObjects(ac.cockpit)); console.log(`cockpit batching: ${b.removed} meshes -> ${b.merged}`); }
  ac.noExplode = true;
  const checklist = new StartChecklist({ el: $('ck'), eng, fm, kind: settings.aircraft, title: ACNAME, hints: FTR?.start });
  const env = { wind: [0, 0, 0], groundAt: (x, z) => carrier.groundAt(x, z, fm.pos[1]) || world.groundAt(x, z) };

  // ---------- state ----------
  const LOOK0 = FTR ? FTR.look ?? -0.13 : isF22 && ac.cockpit?.ownCanopy ? -0.165 : -0.12; // where the pilot looks at first: F-22 glass and displays together
  let paused = true, flying = false, view = params.get('view') || 'cockpit', mouseStick = false, hudOut = false, info = settings.strip !== false, flightHud = null, fuelCap = 1;
  let look = { yaw: 0, pitch: LOOK0 }, fov = 72, orbit = { yaw: +(params.get('oyaw') ?? 2.6), pitch: +(params.get('opitch') ?? 0.12), dist: +(params.get('odist') ?? CAM.orbit), ahead: +(params.get('oahead') ?? 0) };
  let chasePos = null, flybyPos = null, simTime = 0, acc = 0, msgT = 0, lsoT = 0, maxG = 1;
  let flapSel = null; // transports: flap lever notch (null = FBW schedule)
  let gearHandle = 1, hookHandle = 0, canopyOpen = 0, sbHandle = 0, lights = true, landLight = false, trim = 0, bayOpen = false;
  const onSpeed = spec.fcs?.onSpeed ?? 13; // approach AoA (deg)
  const st = { hookPos: 0, canopy: 0 };
  let mission = null; // A400M cargo flight: { to: airport, t0, done }
  let lastTouch = null, bolterT = 0, crashShown = false, launchT = -10, trapInfo = null, lastCv = null, aclsAcc = 0, aarAcc = 0;
  // ACLS: automatic carrier landing (F-22 only, Shift+A)
  const acls = land ? null : new ACLS({
    fm, fcs, carrier, env, mil: MIL, onSpeed, panel: $('acls'),
    ctl: {
      gear: (v) => { if (gearHandle !== v) { gearHandle = v; fm.controls.gear = v; } },
      hook: (v) => { hookHandle = v; },
      sb: (v) => { sbHandle = v; },
      hookDown: () => hookHandle > 0, sbOn: () => sbHandle > 0,
    },
  });

  function message(html, sec = 3, cls = '') { const el = $('msg'); el.innerHTML = html; el.className = cls; msgT = sec; }
  function lso(text, sec = 2) { const el = $('lso'); el.textContent = 'LSO: ' + text; el.classList.remove('hidden'); lsoT = sec; }

  function tasFor(kcas, h) {
    const cas = kcas / KT, qc = 101325 * (Math.pow(1 + 0.2 * (cas / 340.294) ** 2, 3.5) - 1);
    return Math.sqrt(5 * (Math.pow(qc / FS.airPressure(h) + 1, 2 / 7) - 1)) * FS.speedOfSound(h);
  }
  function windVec() {
    const d = windDir * DEG, s = settings.wind / KT;
    return [-Math.sin(d) * s, 0, Math.cos(d) * s];
  }
  // in-flight start along heading `hdg` at airspeed (KCAS), level or on a path angle; adds the wind to the ground velocity
  function airStart(pos, hdg, kcas, gamma = 0, tas = null) {
    const v = tas ?? tasFor(kcas, pos[1]);
    const qd = 0.5 * FS.airDensity(pos[1]) * v * v;
    const alpha = clamp(((spec.mass + (fm.massDelta || 0)) * G) / (qd * spec.ref.area * (spec.fcs?.lift ?? 4.2)) / DEG, 1, 14);
    fm.reset(pos, hdg, v, false, alpha + gamma, gamma);
    const w = windVec();
    fm.vel = fm.vel.map((c, i) => c + w[i]);
  }

  // Türkiye: altitude (m) that clears the terrain by 900 m along a leg of `len` m
  function clearAlt(x, z, hdg, alt, len = 45000) {
    if (!E) return alt;
    const h = hdg * DEG;
    let top = 0;
    for (let d = -3000; d <= len; d += 700) top = Math.max(top, world.terrainHeight(x + Math.sin(h) * d, z - Math.cos(h) * d));
    return Math.max(alt, top + 900);
  }
  // Türkiye: run-in to a range site from the side with the lowest terrain (dist m out); alt = 1 500 ft above the site or
  // 250 m above the highest ground on the way
  function runIn(b, dist) {
    let best = null;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, ux = Math.sin(a), uz = -Math.cos(a);
      let top = 0;
      for (let d = 0; d <= dist + 2000; d += 500) top = Math.max(top, world.terrainHeight(b.x + ux * d, b.z + uz * d));
      if (!best || top < best.top - 1) best = { top, x: b.x + ux * dist, z: b.z + uz * dist };
    }
    best.alt = Math.max((b.h || 0) + 1500 / FT, best.top + 250);
    return best;
  }
  // Türkiye: final approach length (NM, at most 8) on which the 3 deg path stays 80 m clear of the ground
  function finalDist(r, p) {
    const h = p.heading * DEG;
    let nm = 8;
    for (let d = 1.5; d <= 8; d += 0.25) {
      const m = d * NM, g = world.terrainHeight(p.pos[0] - Math.sin(h) * m, p.pos[2] + Math.cos(h) * m);
      if (g > p.pos[1] + m * Math.tan(3 * DEG) - 80) { nm = Math.max(2, d - 0.5); break; }
    }
    return (E.finalNM = Math.round(nm * 2) / 2);
  }
  // wind for this start (Türkiye): down the runway for the base starts, down the angled deck otherwise; the ship always
  // steams into the wind
  function setWind(s) {
    if (!E) return;
    const rw = ['runway', 'stand', 'rwyfinal', 'cargo'].includes(s) && E.rwy ? E.rwy : land ? E.rwy : null;
    const p = rw && world.runwayStart(rw.a, rw.ri, rw.end, 0);
    windDir = p ? Math.round(p.heading) : (SITES.site.heading - carrier.L.angle + 360) % 360;
    carrier.place(E.cvn[0], E.cvn[1], (windDir + carrier.L.angle + 360) % 360);
    applyEnv();
  }
  const reload = () => {
    save();
    const u = new URL(location.href);
    for (const k of ['ac', 'start', 'base', 'rwy', 'stand', 'cvn', 'step']) u.searchParams.delete(k);
    u.searchParams.set('auto', '1');
    location.replace(u.href);
  };
  // start / restart a flight. Türkiye: the start may lie outside the loaded tiles (after a long flight): load them
  // first; another base, carrier station or a far start gets a fresh origin with a page reload. false = reloading
  let loadingStart = false;
  // the chosen start needs a page reload: other aircraft / quality, other carrier station or range, or a place far away
  function mustReload() {
    if (settings.quality !== loadedQ || settings.aircraft !== loadedAc) return true;
    if (!E) return false;
    const S = pickSites(EARTH_TILES, settings, CATALOG); S.navy = navy;
    return S.site !== SITES.site || S.rangeKey !== SITES.rangeKey || Math.hypot(...world.geo.toXZ(...startPlace(settings.start, S))) > 90000;
  }
  async function begin() {
    if (mustReload()) { reload(); return false; }
    if (E) SITES.base = pickSites(EARTH_TILES, settings, CATALOG).base;
    setDep(); aarPlace();
    if (!E) { startFlight(); return true; }
    if (loadingStart) return false;
    const [x, z] = world.geo.toXZ(...startPlace(settings.start, SITES));
    if (world.missing([[x, z]], 25000).length) {
      loadingStart = true;
      const p0 = paused;
      paused = true;
      message('Arazi yükleniyor…', 1e9);
      world.vel = [0, 0];
      await world.ensure([[x, z]], 25000);
      loadingStart = false;
      paused = p0;
    }
    startFlight();
    return true;
  }

  let standTitle = '';
  function startFlight() {
    const s = settings.start;
    setWind(s);
    Object.assign(fm.controls, { pitch: 0, roll: 0, yaw: 0, brake: 0, throttle: 0, flaps: 0, speedbrake: 0, parkingBrake: false, trim: 0 });
    carrier.state.cat = null; carrier.state.arrest = null; carrier.state.prevU = undefined;
    fm.ext = null;
    ap.on = ap.at = false;
    acls?.disengage();
    fcs.reset();
    trim = 0; sbHandle = 0; flapSel = null; canopyOpen = 0; landLight = false; lights = true; bayOpen = false;
    let gear = 1, hook = 0, running = true;
    const aarPose = aar?.start(s);
    if (s === 'cat' || s === 'deck') {
      const p = s === 'cat' ? carrier.catStart(0, spec) : carrier.parkStart(0, spec);
      fm.controls.gear = 1;
      fm.reset(p.pos, p.heading, 0, true);
      running = s === 'cat';
      fm.controls.parkingBrake = s === 'deck';
      if (s === 'deck') canopyOpen = 1;
    } else if (s === 'final3' || s === 'final8') {
      const d = (s === 'final3' ? 3 : 8) * NM;
      const p = carrier.approachStart(d, spec);
      if (s === 'final8') p.pos[1] = 1200 / FT;
      fm.controls.gear = 1;
      airStart(p.pos, p.heading, s === 'final3' ? 145 : 165, s === 'final3' ? -carrier.L.glide * 0.8 : 0);
      hook = 1;
      fm.controls.throttle = 0.5;
      fm.controls.flaps = 1; fm.flap = 1;
    } else if (s === 'strike') {
      // B-2 bombing run: 12,000 ft, 320 KCAS, 30 km out from base A, coming in from the middle of the map
      const b = combat.bases.sites[0] || { x: 0, z: 0 };
      const l = Math.hypot(b.x, b.z) || 1, dx = -b.x / l, dz = -b.z / l;
      const run = E ? runIn(b, 30000) : null;
      const x = run ? run.x : clamp(b.x + dx * 30000, -38000, 38000), z = run ? run.z : clamp(b.z + dz * 30000, -38000, 38000);
      gear = 0;
      fm.controls.gear = 0;
      const hdg = ((Math.atan2(b.x - x, -(b.z - z)) / DEG) + 360) % 360;
      airStart([x, clearAlt(x, z, hdg, Math.max(12000 / FT, (b.h || 0) + 2700)), z], hdg, 320);
      fm.controls.throttle = 0.7;
    } else if (s === 'recon') {
      // SR-71: FL780, Mach 3.0, 160 km out, heading for the first target (the three sites lie within ~60 km)
      const B = combat.bases.sites;
      const c = B.length ? B.reduce((a, b) => ({ x: a.x + b.x / B.length, z: a.z + b.z / B.length }), { x: 0, z: 0 }) : { x: 0, z: 0 };
      const f = B[0] || c, ang = Math.atan2(f.z - c.z, f.x - c.x) + Math.PI * 0.85;
      const rs = E && world.geo.toXZ(...startPlace('recon', SITES)); // Türkiye: run-in from the middle of the country
      const x = rs ? rs[0] : f.x + Math.cos(ang) * 160000, z = rs ? rs[1] : f.z + Math.sin(ang) * 160000, h = 78000 / FT;
      gear = 0;
      fm.controls.gear = 0;
      airStart([x, h, z], ((Math.atan2(f.x - x, -(f.z - z)) / DEG) + 360) % 360, 0, 0, 3.0 * FS.speedOfSound(h));
      fm.controls.throttle = 1;
    } else if (s === 'aar' && aarPose) {
      // F-22 behind the A400M tanker: 650 m back, 35 m low, same true airspeed
      gear = 0;
      fm.controls.gear = 0;
      airStart(aarPose.pos, aarPose.hdg, 0, 0, aarPose.tas);
      fm.controls.throttle = 0.55;
    } else if (s === 'tanker') {
      // A400M tanker: FL150, 220 KCAS over the middle of the islands
      gear = 0;
      fm.controls.gear = 0;
      { const x = E ? E.apt.x : -4000, z = E ? E.apt.z : 2000; airStart([x, clearAlt(x, z, 70, 15000 / FT), z], 70, 220); }
      fm.controls.throttle = 0.62;
    } else if (s === 'airdrop') {
      // A400M airdrop: 1 500 ft above drop zone A, 180 KCAS, 14 km out, coming in from the middle of the map
      const b = combat.bases.sites[0] || { x: 0, z: 0, h: 0 };
      const l = Math.hypot(b.x, b.z) || 1, dx = -b.x / l, dz = -b.z / l;
      const run = E ? runIn(b, 14000) : null;
      const x = run ? run.x : clamp(b.x + dx * 14000, -38000, 38000), z = run ? run.z : clamp(b.z + dz * 14000, -38000, 38000);
      gear = 0;
      fm.controls.gear = 0;
      airStart([x, run ? run.alt : Math.max(b.h || 0, 0) + 1500 / FT, z], ((Math.atan2(b.x - x, -(b.z - z)) / DEG) + 360) % 360, 180);
      fm.controls.throttle = 0.45;
    } else if (s === 'stand') {
      const list = standStarts(world, dep.a, spec.ref.span > 36), p = list[settings.stand - 1] || list[0], r = world.runwayStart(dep.a, dep.ri, dep.end, 30);
      const [x, , z] = p ? p.pos : r.pos;
      fm.controls.gear = 1;
      fm.reset([x, world.groundAt(x, z).height + spec.restHeight, z], p ? p.heading : r.heading, 0, true);
      fm.controls.parkingBrake = true;
      standTitle = p?.title || 'Park yeri';
    } else if (s === 'air' && airlift) {
      // A400M: 8 000 ft, 220 KCAS, 20 NM out from the main airport
      const r = mainRwy(), p = world.runwayStart(r.a, r.ri, r.end, 0), h = p.heading * DEG;
      gear = 0;
      fm.controls.gear = 0;
      const x = p.pos[0] - Math.sin(h) * 20 * NM, z = p.pos[2] + Math.cos(h) * 20 * NM;
      airStart([x, clearAlt(x, z, p.heading, 8000 / FT), z], p.heading, 220);
      fm.controls.throttle = 0.5;
    } else if (s === 'air' && (isB2 || isF117 || isSR71)) {
      // B-2: FL250, 300 KCAS, 25 NM out from the main airport
      const r = mainRwy(), p = world.runwayStart(r.a, r.ri, r.end, 0), h = p.heading * DEG;
      gear = 0;
      fm.controls.gear = 0;
      airStart([p.pos[0] - Math.sin(h) * 25 * NM, 25000 / FT, p.pos[2] + Math.cos(h) * 25 * NM], p.heading, 300);
      fm.controls.throttle = 0.62;
    } else if (s === 'fight') {
      // combat: 20,000 ft, 450 KCAS, 15 km from the ship toward the middle of the map (the ship behind you: rearm on
      // the deck), bandits ahead
      // (land based: the same from the chosen airport)
      const ab = land ? mainRwy() : null, cx = ab ? ab.a.x : carrier.pos[0], cz = ab ? ab.a.z : carrier.pos[1], l = Math.hypot(cx, cz) || 1, hs = (ab ? world.runwayStart(ab.a, ab.ri, ab.end, 0).heading : carrier.heading) * DEG;
      const dx = E ? Math.sin(hs) : -cx / l, dz = E ? -Math.cos(hs) : -cz / l; // (Türkiye: ahead of the ship, over the open sea)
      gear = 0;
      fm.controls.gear = 0;
      { const hd = ((Math.atan2(dx, -dz) / DEG) + 360) % 360; airStart([cx + dx * 15000, land ? clearAlt(cx + dx * 15000, cz + dz * 15000, hd, 20000 / FT) : 20000 / FT, cz + dz * 15000], hd, 450); }
      fm.controls.throttle = 0.72;
    } else if (s === 'air' && land) {
      // land based fighter: 15,000 ft, 400 KCAS, 25 NM out from the chosen airport
      const r = mainRwy(), p = world.runwayStart(r.a, r.ri, r.end, 0), h = p.heading * DEG, x = p.pos[0] - Math.sin(h) * 25 * NM, z = p.pos[2] + Math.cos(h) * 25 * NM;
      gear = 0;
      fm.controls.gear = 0;
      airStart([x, clearAlt(x, z, p.heading, 15000 / FT), z], p.heading, 400);
      fm.controls.throttle = 0.6;
    } else if (s === 'air') {
      const p = carrier.landingPoint(-20 * NM);
      gear = 0;
      fm.controls.gear = 0;
      airStart([p.x, 15000 / FT, p.z], p.heading, 400);
      fm.controls.throttle = 0.6;
    } else if (s === 'rwyfinal') {
      // straight-in to the main airport's longest runway, 8 NM, on a 3 deg path, gear down
      const r = mainRwy(), p = world.runwayStart(r.a, r.ri, r.end, 0), h = p.heading * DEG;
      const d = (E ? finalDist(r, p) : 8) * NM;
      fm.controls.gear = 1;
      airStart([p.pos[0] - Math.sin(h) * d, p.pos[1] + d * Math.tan(3 * DEG) + 15, p.pos[2] + Math.cos(h) * d], p.heading, airlift ? 130 : isSR71 ? 175 : 160, -3);
      fm.controls.throttle = 0.45;
    } else {
      const r = mainRwy();
      const p = world.runwayStart(r.a, r.ri, r.end, 30);
      fm.controls.gear = 1;
      fm.reset([p.pos[0], p.pos[1] + spec.restHeight, p.pos[2]], p.heading, 0, true);
    }
    // cold & dark (menu option): ground starts begin with everything off; the deck start always does
    const cold = fm.onGround && (s === 'deck' || (settings.state === 'cold' && ['runway', 'stand', 'cargo'].includes(s)));
    if (cold) {
      running = false;
      fm.controls.parkingBrake = true;
      lights = false;
      if (!land) canopyOpen = 1;
    }
    gearHandle = gear; fm.controls.gear = gear; fm.gearPos = gear;
    hookHandle = hook; st.hookPos = hook; carrier.state.hookPos = hook;
    st.canopy = canopyOpen;
    eng.reset(running);
    if (s === 'aar') eng.fuel = 1600; // nearly bingo: go get fuel
    if (s === 'tanker') eng.fuel = 45000; // tanker load
    checklist.reset();
    checklist.show(cold);
    if (!fm.onGround && running) { eng.n2 = 70 + 30 * Math.min(1, fm.controls.throttle / MIL); }
    if (s === 'cat') { const r = carrier.catKey(fm); if (r) message(`<b>${carrier.L.cats[0].name}</b><small>${r.msg}</small>`, 7); }
    else if (cold) message(`<b>Cold &amp; Dark · ${ACNAME}</b><small>Her şey kapalı. Sağdaki kontrol listesini takip et: kokpitte BATT → ${eng.apuName} → motor şalterleri (veya Ctrl+E otomatik marş) · Shift+C liste</small>`, 10);
    else if (s.startsWith('final')) message(`<b>Gemiye yaklaşma</b><small>Takım ve kanca aşağıda. AoA ${onSpeed}° (HUD braketi FPM'de), köfteyi (sağdaki turuncu ışık) yeşil çizgide tut</small>`, 7);
    else if (s === 'strike') message(combat.active ? `<b>Bombardıman görevi</b><small>${E ? 'Eğitim hedefi A' : 'Üs A'} önde 30 km · M bomba yuvaları · J bomba bırak (basılı tut: seri) · yerdeki daire bombanın düşeceği yer · uçaksavarlara dikkat</small>` : '<b>Muharebe kapalı</b><small>Menüden zorluk seç</small>', 9);
    else if (s === 'aar') message('<b>Havada yakıt ikmali · FL150</b><small>Önündeki A400M tankerin kanat altındaki sepetlerden birine probu (burnun sağında) sok: hizala, 1-2 m/s ile yaklaş. Bağlıyken yakıt akar; geri çekilerek ayrıl. Yakıtın az!</small>', 11);
    else if (s === 'tanker') message('<b>Tanker görevi · FL150</b><small>Shift+M ile ikmal hortumlarını aç ve sabit uç (yatış < 30°, 170-285 kt). F-22\'ler arkana gelip sepete girer ve yakıt alır</small>', 10);
    else if (s === 'airdrop') message(combat.active ? '<b>Havadan ikmal</b><small>DZ A önde 14 km · M kargo rampası · J palet at (basılı: seri) · yerdeki halka paletin düşeceği yer, yeşil olunca bırak · uçaksavara karşı 6 flare</small>' : '<b>Muharebe kapalı</b><small>Menüden zorluk seç (ikmal görevi için)</small>', 10);
    else if (s === 'cargo') message(`<b>Kargo uçuşu → ${milBase?.name || 'askerî üs'}</b><small>${E ? `${mainRwy().a.name} pistinden kalk, ${milBase ? Math.round(Math.hypot(milBase.x - E.apt.x, milBase.z - E.apt.z) / NM) + ' NM uzaktaki' : ''} üsse uç, in ve dur.` : `${mainRwy().a.name} pistinden kalk, ${milBase?.name} pistine uç, in ve dur.`} HUD'daki ok ve mesafe üssü gösterir · F4 tam güç, 110 kt'ta kaldır</small>`, 10);
    else if (s === 'stand') message(`<b>${standTitle} · ${dep.a.name}</b><small>Park freni çekili (V bırakır). Piste kadar taksi yap; Q / E burun tekerini çevirir</small>`, 7);
    else if (s === 'recon') message(combat.active ? '<b>Stratejik keşif · FL780 · Mach 3</b><small>Üç hedefi fotoğrafla: J kameraları aç, hedefleri ekrandaki kamera şeridine al (yükseklik arttıkça şerit genişler). SAM\'lar 79.000 ft üstüne çıkamaz — yüksek ve hızlı kal. Sonra üsse dön, in, N paraşüt</small>' : '<b>Muharebe kapalı</b><small>Menüden zorluk seç</small>', 12);
    else if (s === 'air' && airlift) message(`<b>8.000 ft · 220 kt</b><small>Havalimanına 20 NM. M kargo rampası · N spoiler</small>`, 6);
    else if (s === 'air' && isSR71) message('<b>FL250 · 300 kt</b><small>Havalimanına 25 NM. F4 tam güç + afterburner ile tırman: Mach 3, 80.000 ft</small>', 6);
    else if (s === 'air' && isF117) message('<b>FL250 · 300 kt</b><small>Havalimanına 25 NM. M silah yuvaları · N ruddervator hava freni</small>', 6);
    else if (s === 'air' && isB2) message('<b>FL250 · 300 kt</b><small>Havalimanına 25 NM. M bomba yuvaları · N drag rudder (hava freni)</small>', 6);
    else if (s === 'fight') message(combat?.active ? `<b>Hava muharebesi</b><small>Haydutlar önde · Tab silah · J ateş · Shift+Tab hedef · 6 flare · ${land ? 'piste' : 'gemiye'} inip dur = yeniden silahlan</small>` : '<b>Muharebe kapalı</b><small>Menüden zorluk seç</small>', 8);
    else if (s === 'air' && land) message('<b>15.000 ft · 400 kt</b><small>Havalimanına 25 NM. G takım · N hava freni</small>', 5);
    else if (s === 'air') message('<b>15.000 ft · 400 kt</b><small>Gemi önünde 20 NM. G takım · K kanca</small>', 5);
    else if (s === 'rwyfinal') message(`<b>Piste yaklaşma · ${E ? E.finalNM + ' NM · ' + E.apt.name : '8 NM'}</b><small>Takım aşağıda. AoA ${onSpeed}°, 3° süzülüş, ~150 kt</small>`, 7);
    else if (isSR71) message('<b>Kara pisti · SR-71</b><small>F4 tam güç + afterburner (2× J58), ~210 kt\'ta S ile kaldır, G takım. İnişte N sürükleme paraşütü</small>', 8);
    else if (isC17) message('<b>Kara pisti · C-17</b><small>F4 tam güç (4× F117), 120 kt\'ta S ile kaldır, G takım · M rampa</small>', 7);
    else if (isA400) message('<b>Kara pisti · A400M</b><small>F4 tam güç (4× TP400 turboprop), 110 kt\'ta S ile kaldır, G takım</small>', 7);
    else if (isF117) message('<b>Kara pisti · F-117</b><small>F4 tam güç (2× F404, afterburner yok), 165 kt\'ta S ile kaldır, G takım. Gece daha iyi: menüden saati 22:00 yap</small>', 7);
    else if (isB2) message('<b>Kara pisti · B-2</b><small>F4 tam güç (4× F118, afterburner yok), 140 kt\'ta S ile kaldır, G takım</small>', 7);
    else message(`<b>Kara pisti${FTR ? ` · ${FTR.label}` : ''}</b><small>F4 tam afterburner, ${FTR?.rotate || 145} kt'ta S ile kaldır, G takım</small>`, 6);
    mission = s === 'cargo' && milBase ? { to: milBase, t0: simTime, done: false } : null;
    maxG = 1; gStrain = 0; gRed = 0; crashShown = false; trapInfo = null; bolterT = 0; lastTouch = fm.touchdown;
    chasePos = flybyPos = null;
    acc = 0;
    ac.reset?.();
    crash.reset();
    map.trail = [];
    combat?.reset();
    fm.events.length = 0;
    look = { yaw: 0, pitch: LOOK0 };
  }

  // ---------- menu ----------
  let picker = null;
  const seg = (id, key, cb) => {
    const el = $(id);
    const sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(settings[key])));
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings[key] = b.dataset.v; sync(); cb?.(); save(); });
    sync();
  };
  const slider = (id, key, fmt, cb) => {
    const el = $(id), lab = $(id + '-l');
    el.value = settings[key];
    const upd = () => { settings[key] = +el.value; lab.textContent = fmt(settings[key]); cb?.(); save(); };
    el.addEventListener('input', upd);
    lab.textContent = fmt(settings[key]);
  };
  const fmtTime = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  seg('opt-ac', 'aircraft', () => picker?.refresh()); // the aircraft itself loads on 'Uçuşa başla' (page reload)
  // world selector (same saved choice as flight.html: a reload with ?world=…), base and carrier station pickers
  for (const b of $('opt-world').children) { b.classList.toggle('on', (b.dataset.v === 'earth') === EARTH); b.disabled = b.dataset.v === 'earth' && !EARTH_OK; }
  $('opt-world').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || (b.dataset.v === 'earth') === EARTH) return;
    localStorage.setItem('tflight.world', b.dataset.v);
    save();
    const u = new URL(location.href);
    u.searchParams.set('world', b.dataset.v);
    for (const k of ['start', 'ac', 'base', 'rwy', 'stand', 'cvn', 'auto']) u.searchParams.delete(k);
    u.searchParams.set('step', 'loc');
    location.href = u.href;
  });
  document.body.classList.toggle('earth', EARTH);
  seg('opt-clouds', 'clouds', applyEnv);
  seg('opt-quality', 'quality');
  seg('opt-rscale', 'renderScale', () => {
    if (settings.renderScale !== 'auto') settings.renderScale = +settings.renderScale;
    const P2 = resolveGfx(settings, GFX.gpu);
    Object.assign(GFX, { scaleMin: P2.scaleMin, scaleMax: P2.scaleMax, dynRes: P2.dynRes });
    dynRes.apply(GFX.scaleMax);
  });
  seg('opt-fps', 'fpsShow', () => { settings.fpsShow = settings.fpsShow === true || settings.fpsShow === 'true'; });
  seg('opt-combat', 'combat');
  seg('opt-state', 'state');
  slider('opt-time', 'time', fmtTime, applyEnv);
  slider('opt-wind', 'wind', (v) => `${v} kt`, applyEnv);
  slider('opt-vol', 'volume', (v) => `%${Math.round(v * 100)}`, () => { sound.volume = settings.volume; sound.setMuted(sound.muted); });
  const loadedQ = settings.quality, loadedAc = settings.aircraft;
  document.title = `T-Flight — ${ACNAME}`;
  // two steps like flight.html: 1 aircraft, 2 start place + conditions
  const SPEC = {
    f22: ['Avcı uçağı', '1 pilot', '2× F119-PW-100', 'Mach 2,2', '38 t'], b2: ['Bombardıman', '2 pilot', '4× F118-GE-100', 'Mach 0,95', '171 t'],
    f117: ['Gizli taarruz', '1 pilot', '2× F404-GE-F1D2', 'Mach 0,92', '24 t'], sr71: ['Keşif', '2 kişi', '2× J58', 'Mach 3,2', '78 t'],
    ...Object.fromEntries(Object.entries(FIGHTERS).map(([k, f]) => [k, f.info])),
    a400: ['Nakliye', '3 kişi', '4× TP400-D6 turboprop', 'Mach 0,72', '141 t'], c17: ['Ağır nakliye', '3 kişi', '4× F117-PW-100', 'Mach 0,77', '265 t'],
  };
  const setStep = (s) => { $('menu').dataset.step = s; picker._cond(false); if (s === 'loc') { picker._drawDiagrams(); document.querySelector('#fc-apts .apt.on')?.scrollIntoView({ block: 'center' }); } for (const b of document.querySelectorAll('.fc-steps button')) b.classList.toggle('on', b.dataset.step === s); };
  let viewer = null;
  Object.defineProperty(settings, 'fallback', { enumerable: false, value: (ac) => { const k = START0[ac]; return k === 'cat' ? `sea:${EARTH ? settings.cvn : 'cvn'}:cat` : k === 'runway' ? '' : k === 'cargo' ? `${settings.base}:cargo` : `m:${k}`; } });
  picker = new MilPicker({ world, page: settings, starts: STARTS, carrier, cargoTo, best: (a) => { const r = bestEnd(world, a); return r.r.ends[r.end]; },
    range: () => pickSites(EARTH_TILES, settings, CATALOG).rangeKey, targets: () => (settings.aircraft === loadedAc && combat.bases?.sites) || [], onChange: () => { save(); syncMenu(); } });
  $('btn-opt').onclick = () => $('btn-opt').classList.toggle('on', !$('optwin').classList.toggle('hidden'));
  $('fc-livs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    settings.skins[settings.aircraft] = b.dataset.v; save();
    if (settings.aircraft === loadedAc) paintSkin(ac.root, loadedAc, b.dataset.v, true);
  });
  function syncMenu() {
    const skins = SKINS[settings.aircraft], skin = skins.some((k) => k.id === settings.skins[settings.aircraft]) ? settings.skins[settings.aircraft] : 'default';
    $('fc-livs').innerHTML = skins.map((k) => `<button data-v="${k.id}" class="${k.id === skin ? 'on' : ''}">${k.name}</button>`).join('');
    const a = settings.aircraft, name = document.querySelector(`#opt-ac [data-v="${a}"] b`).textContent;
    if (!$('menu').classList.contains('hidden')) (viewer ||= new AcViewer($('ac-view'))).show(a, settings.skins[a] || 'default').catch((e) => console.warn('3D preview', a, e));
    $('st-ac').textContent = $('ac-title').textContent = name;
    $('ac-spec').innerHTML = ['Görev', 'Mürettebat', 'Motor', 'En yüksek hız', 'En çok kalkış ağırlığı'].map((k, i) => `<div><dt>${k}</dt><dd>${SPEC[a][i]}</dd></div>`).join('');
    const air = ['air', 'rwyfinal', 'strike', 'recon', 'airdrop', 'aar', 'tanker', 'fight', 'final3', 'final8'].includes(settings.start);
    $('opt-state').style.opacity = air ? 0.4 : 1;
    $('fc-condbtn').textContent = `Hava ve saat: ${fmtTime(settings.time)}, ${{ clear: 'açık', few: 'az bulutlu', scattered: 'parçalı bulutlu', broken: 'çok bulutlu' }[settings.clouds] || ''}`;
    if (!flying) $('btn-fly').textContent = mustReload() ? 'Yükle ve başla' : 'Uçuşa başla';
  }
  $('menu').addEventListener('click', syncMenu);
  $('menu').addEventListener('input', syncMenu);
  for (const b of document.querySelectorAll('.fc-steps button')) b.addEventListener('click', () => setStep(b.dataset.step));
  $('btn-next').onclick = () => setStep('loc');
  $('btn-prev').onclick = () => setStep('ac');
  if (mp) { document.body.classList.add('mp-mil'); document.querySelector('#menu .fc-link').textContent = '‹ Ana menü'; }
  // the page opens on step 2 when the aircraft was already picked (link from flight.html, or a region change)
  setStep(params.has('ac') || params.get('step') === 'loc' ? 'loc' : 'ac');
  function openMenu() {
    paused = true; $('msg').className = 'hidden'; msgT = 0;
    if (flying) setStep('ac');
    // in flight the blue button is 'Uçuşa dön', the others step back
    for (const id of ['btn-next', 'btn-fly']) $(id).classList.toggle('primary', !flying);
    $('btn-fly').textContent = flying ? 'Yeni uçuş başlat' : 'Uçuşa başla';
    for (const id of ['btn-resume', 'btn-x']) $(id).classList.toggle('hidden', !flying);
    $('menu-sub').textContent = flying ? 'Uçuş duraklatıldı' : '';
    $('menu').classList.remove('hidden');
    syncMenu();
  }
  function closeMenu() { $('menu').classList.add('hidden'); }
  $('btn-fly').onclick = () => {
    sound.start();
    if (mustReload()) { reload(); return; }
    applyEnv();
    begin().then((ok) => { if (!ok) return; closeMenu(); flying = true; paused = false; });
  };
  const resume = () => {
    if (!flying) return;
    if (settings.aircraft !== loadedAc) document.querySelector(`#opt-ac [data-v="${loadedAc}"]`).click(); // another card was picked but not started
    sound.start(); closeMenu(); paused = false;
  };
  $('btn-resume').onclick = $('btn-x').onclick = resume;
  applyIcons();
  // top bar + destination (same as flight.html)
  const goTo = new GoTo({ world, win: $('gotowin'), banner: $('gobar'), map, pos: () => [fm.pos[0], fm.pos[2]], message });
  const blocked = () => !flying || !$('menu').classList.contains('hidden');
  const togglePause = () => { paused = !paused; message(paused ? 'DURAKLATILDI <small>P ile devam</small>' : 'Devam', paused ? 1e9 : 0.6); };
  function apKey() {
    const r = fm.instruments(env); acls?.active && acls.disengage();
    if (ap.on) { ap.at = false; message(ap.disengage(), 2); } else if (fm.onGround) message('Otopilot yerde açılmaz — önce kalk', 2, 'bad');
    else { ap.engage(r); if (!ap.at && !gearHandle) ap.toggleAT(r, fm.controls.throttle); message(`<b>Otopilot açık</b><small>${ap.alt} ft yüksekliği${goTo.dest ? ` tutar, seni ${goTo.dest.name} üstüne götürür` : ' ve yönünü tutar'}. Lövyeye dokununca kapanır.</small>`, 4); }
    sound.click();
  }
  addEventListener('mousemove', (e) => $('topbar').classList.toggle('show', (e.clientY < 70 || $('topbar').matches(':hover')) && !mouseStick && !blocked()));
  $('topbar').addEventListener('click', (e) => {
    const cmd = e.target.closest('button')?.dataset.cmd; if (!cmd) return; sound.start();
    ({ home: openMenu, goto: () => goTo.toggle(), autopilot: apKey, map: () => $('mapwin').classList.toggle('hidden'), checklist: () => checklist.show(), help: () => $('help').classList.remove('hidden'), pause: togglePause,
      view: () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]) })[cmd]?.();
  });
  { // windows are dragged by the title
    let d = null;
    for (const t of document.querySelectorAll('.win > .title')) t.addEventListener('mousedown', (e) => { if (e.target.closest('.x')) return; const w = t.parentElement, b = w.getBoundingClientRect(); Object.assign(w.style, { left: b.left + 'px', top: b.top + 'px', right: 'auto', transform: 'none' }); d = { w, x: e.clientX - b.left, y: e.clientY - b.top }; });
    addEventListener('mousemove', (e) => { if (d) { d.w.style.left = Math.max(0, Math.min(innerWidth - 80, e.clientX - d.x)) + 'px'; d.w.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - d.y)) + 'px'; } });
    addEventListener('mouseup', () => (d = null));
  }
  $('btn-help').onclick = () => $('help').classList.remove('hidden');
  for (const x of document.querySelectorAll('[data-close]')) x.onclick = () => $(x.dataset.close).classList.add('hidden');

  function applyEnv() {
    world.setEnvironment({ time: settings.time, clouds: settings.clouds, cloudBase: 1400, visibility: 50000, rain: 0, windDir, windKt: settings.wind });
  }

  // ---------- input ----------
  const keys = new Set();
  let shift = false, ctrl = false, abGate = false;
  const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  const VIEWS = ['cockpit', 'chase', 'orbit', 'lso', 'flyby'];
  const VIEW_TR = { cockpit: 'Kokpit', chase: 'Takip', orbit: 'Dış görünüm', lso: land ? 'Pist kenarı' : 'LSO platformu', flyby: 'Geçiş' };
  const setView = (v) => { view = v; chasePos = flybyPos = null; $('viewname').textContent = VIEW_TR[v]; message(VIEW_TR[v], 1); };
  const PREVENT = ['F9', 'F6', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Slash', 'F1', 'F2', 'F3', 'F4', 'Tab', 'Period', 'KeyE', 'Backquote', 'KeyJ'];
  addEventListener('keydown', (e) => {
    shift = e.shiftKey; ctrl = e.ctrlKey;
    const k = e.code;
    if (PREVENT.includes(k) && (k !== 'KeyE' || e.ctrlKey)) e.preventDefault();
    if (/INPUT/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range') return;
    if (!$('help').classList.contains('hidden')) { if (k === 'Escape' || k === 'KeyH') $('help').classList.add('hidden'); return; }
    if (!$('menu').classList.contains('hidden')) {
      if (k === 'Escape') resume();
      if (k === 'KeyH') $('help').classList.remove('hidden');
      if (k === 'Enter') $(flying ? 'btn-resume' : $('menu').dataset.step === 'ac' ? 'btn-next' : 'btn-fly').click(); // the blue button
      return;
    }
    if (e.repeat) { keys.add(k); return; }
    keys.add(k);
    sound.start();
    // throttle: the AB detent — a fresh press at MIL lets the lever into the afterburner
    if (['KeyR', 'PageUp', 'F3'].includes(k) && !shift) abGate = !eng.hasAB || fm.controls.throttle >= MIL - 0.002;
    if (k === 'Escape') openMenu();
    else if (k === 'KeyH') $('help').classList.remove('hidden');
    else if (k === 'KeyP') togglePause();
    else if (k === 'Backspace') begin();
    else if (k === 'KeyC' && shift) checklist.show();
    else if (k === 'KeyC') setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]);
    else if (/^Digit[1-5]$/.test(k)) setView(VIEWS[+k[5] - 1]);
    else if (k === 'Space') { mouseStick = !mouseStick; $('stick').classList.toggle('hidden', !mouseStick); message(mouseStick ? 'Fare lövye AÇIK' : 'Fare lövye KAPALI', 1); }
    else if (k === 'KeyG') toggleGear();
    else if (k === 'KeyK') toggleHook();
    else if (k === 'KeyW' && shift && fm.wingKey) { keys.delete(k); message(fm.wingKey(), 1.8); sound.click(); } // F-14: swing wing
    else if ((k === 'KeyN' || k === 'Slash') && isSR71) chuteKey();
    else if (k === 'KeyN' || k === 'Slash') { sbHandle = sbHandle ? 0 : 1; message(`Hava freni ${sbHandle ? 'AÇIK' : 'KAPALI'}`, 1); sound.click(); }
    else if ((k === 'KeyV' && !ctrl) || (k === 'Period' && ctrl)) { fm.controls.parkingBrake = !fm.controls.parkingBrake; message(fm.controls.parkingBrake ? 'Park freni ÇEKİLDİ' : 'Park freni bırakıldı', 1.2); sound.click(); }
    else if (k === 'KeyE' && (ctrl || shift)) engineKey();
    else if (k === 'KeyO' && shift) apKey();
    else if (k === 'F6') goTo.toggle();
    else if (k === 'KeyO') canopyKey();
    else if (k === 'KeyL' && shift) { landLight = !landLight; message(`İniş farı ${landLight ? 'AÇIK' : 'KAPALI'}`, 1); sound.click(); }
    else if (k === 'KeyL') { lights = !lights; message(`Dış ışıklar ${lights ? 'AÇIK' : 'KAPALI'}`, 1); sound.click(); }
    else if (k === 'KeyU') { hudOut = !hudOut; message(`Takip görünümü HUD ${hudOut ? "AÇIK" : "KAPALI"}`, 1); }
    else if (k === 'KeyI') { info = settings.strip = !info; save(); }
    else if ((k === 'KeyM' && ctrl) || k === 'F9') { $('mapwin').classList.toggle('hidden'); sound.click(); }
    else if (k === 'KeyM' && shift && isA400) { if (aar?.active) { aar.hose = !aar.hose; message(`İkmal hortumları ${aar.hose ? 'UZATILIYOR' : 'TOPLANIYOR'}`, 1.5); } else message('İkmal hortumları yalnız tanker görevinde', 1.5, 'bad'); sound.click(); }
    else if (k === 'KeyM' && noBay) message(`${ACNAME}: silah yuvası yok, füzeler kanat ve gövde altında`, 1.8);
    else if (k === 'KeyM') { bayOpen = !bayOpen; message(`${bayWord} ${bayOpen ? 'AÇIK' : 'KAPALI'}`, 1.2); sound.click(); }
    else if (k === 'KeyA' && shift && aar?.active && !isA400) {
      // a tanker is up: Shift+A = automatic join and refuel (the carrier ACLS otherwise)
      if (acls?.active) acls.disengage();
      message(aar.apOn ? aar.disengageAp() : aar.engageAp(), 2.5); sound.click();
    } else if (k === 'KeyA' && shift && land) apKey();
    else if (k === 'KeyA' && shift && acls) { message(acls.active ? acls.disengage('ACLS ayrıldı') : acls.engage(), 2); sound.click(); }
    else if (k === 'KeyT' && shift && aar && !isA400) { message(aar.call(), 6); sound.click(); }
    else if (k === 'Tab' && combat) { const t = shift ? combat.nextTarget() : combat.cycle(); message(t, 1.2); }
    else if (k === 'KeyJ' && combat) { const t = releaseKey(); if (!safe()) combat.trigger = true; if (t) message(t, 1.5); }
    else if ((k === 'Backquote' || k === 'Digit6') && combat) combat.countermeasures();
    else if (k === 'Enter' && land) message(`${ACNAME} katapulttan kalkamaz — kara pistini kullan`, 2, 'bad');
    else if (k === 'Enter') { const r = carrier.catKey(fm); if (r) message(r.msg, 3, r.bad ? 'bad' : ''); sound.click(); }
    else if (k === 'F1') fm.controls.throttle = 0;
    else if (k === 'F4') fm.controls.throttle = 1;
    else if (k === 'KeyR' && shift) { fm.controls.throttle = eng.hasAB ? MIL : 1; message('MIL', 0.8); }
    else if (k === 'Home' && shift) { look = { yaw: 0, pitch: LOOK0 }; fov = 72; }
  });
  addEventListener('keyup', (e) => { if (e.code === 'KeyJ' && combat) combat.trigger = false; keys.delete(e.code); shift = e.shiftKey; ctrl = e.ctrlKey; });
  addEventListener('blur', () => keys.clear());
  const down = (...c) => c.some((k) => keys.has(k));

  function toggleGear() {
    if (gearHandle && (fm.wow || fm.onGround)) { message('Yerdeyken iniş takımı toplanamaz', 1.5, 'bad'); return; }
    gearHandle = gearHandle ? 0 : 1;
    fm.controls.gear = gearHandle;
    message(`İniş takımı ${gearHandle ? 'AŞAĞI' : 'YUKARI'}`, 1.2);
    sound.click();
  }
  function toggleHook() {
    if (!spec.hook) { message(`${ACNAME}: kuyruk kancası yok`, 1.5, 'bad'); return; }
    hookHandle = hookHandle ? 0 : 1;
    message(`Kanca ${hookHandle ? 'AŞAĞI' : 'YUKARI'}`, 1.2);
    sound.click();
  }
  function engineKey() {
    const r = eng.toggle();
    message(r === 'start' ? `Otomatik marş: AKÜ → ${eng.apuName} → motorlar sırayla (≈${eng.n > 2 ? 55 : 35} sn)` : r === 'nofuel' ? 'Yakıt yok' : 'Motorlar KAPATILDI', 2.5);
    sound.click();
  }
  // SR-71 drag chute (the flight model's speedbrake): only on the ground or below 200 kt; the aircraft sheds it when
  // too fast, collapses it after the stop, and a second pull jettisons it
  function chuteKey() {
    const ias = fm.instruments(env).ias;
    if (!sbHandle && !fm.onGround && ias > 200) { message('Paraşüt 200 kt üstünde açılmaz', 1.5, 'bad'); return; }
    sbHandle = sbHandle ? 0 : 1;
    message(sbHandle ? 'Sürükleme paraşütü AÇILDI' : 'Paraşüt BIRAKILDI', 1.5);
    sound.click();
  }
  function canopyKey() {
    if (isB2) { message('B-2\'nin açılır kanopisi yok — mürettebat alttaki kapaktan girer', 2, 'bad'); return; }
    if (airlift) { message(`${ACNAME}'de açılır kanopi yok — kargo rampası için M`, 2, 'bad'); return; }
    if (!fm.onGround && !canopyOpen) { message('Uçuşta kanopi açılmaz', 1.2, 'bad'); return; }
    canopyOpen = canopyOpen ? 0 : 1;
    message(`Kanopi ${canopyOpen ? 'AÇILIYOR' : 'KAPANIYOR'}`, 1.2);
    sound.click();
  }

  // mouse: look / orbit / wheel zoom
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // clickable cockpit (MSFS style): hover shows what a control is, left click operates it
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pointerEvent = (type, e) => {
    if (view !== 'cockpit' || mouseStick || !$('menu').classList.contains('hidden') || !ac.cockpit) return { consumed: false };
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return ac.cockpit.pointer(type, raycaster) || { consumed: false };
  };
  canvas.addEventListener('mousedown', (e) => {
    sound.start();
    if (e.button === 0 && mouseStick && combat && flying && !paused) { combat.trigger = !safe(); const t = releaseKey(); if (t) message(t, 1.5); return; }
    if (e.button === 0) { const r = pointerEvent('down', e); if (r.consumed) { sound.click(); if (ac.cockpit.dragging) drag = { b: 0, x: e.clientX, y: e.clientY, cockpit: true }; return; } }
    drag = { b: e.button, x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('mousemove', (e) => {
    const r = pointerEvent('move', e), tip = $('tip');
    canvas.style.cursor = r.cursor || (mouseStick ? 'none' : 'default');
    if (r.label) { tip.textContent = r.label; tip.style.left = e.clientX + 16 + 'px'; tip.style.top = e.clientY + 14 + 'px'; tip.classList.remove('hidden'); }
    else tip.classList.add('hidden');
  });
  // the hint names the switch's state: keep it right after a click, a turn of the wheel or when the pilot's head moves
  setInterval(() => {
    const tip = $('tip'); if (tip.classList.contains('hidden') || drag || !ac.cockpit) return;
    const r = pointerEvent('move', { clientX: mouse.x, clientY: mouse.y });
    if (!r.label) tip.classList.add('hidden'); else if (tip.textContent !== r.label) tip.textContent = r.label;
  }, 200);
  addEventListener('mouseup', (e) => { if (e.button === 0 && combat && mouseStick) combat.trigger = false; if (drag?.cockpit) ac.cockpit?.dragEnd(); drag = null; });
  addEventListener('mousemove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.cockpit) { ac.cockpit?.dragMove(dx, dy); return; }
    if (view === 'cockpit' && (drag.b === 2 || (drag.b === 0 && !mouseStick))) {
      look.yaw = clamp(look.yaw - dx * 0.0035, -2.8, 2.8);
      look.pitch = clamp(look.pitch - dy * 0.0035, -1.3, 1.3);
    } else if (view !== 'cockpit' && (drag.b === 2 || (drag.b === 0 && !mouseStick))) {
      if (view !== 'orbit') setView('orbit');
      orbit.yaw -= dx * 0.006;
      orbit.pitch = clamp(orbit.pitch + dy * 0.006, -1.2, 1.45);
    }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (view === 'cockpit' && ac.cockpit?.wheel?.(e.deltaY)) { sound.click(); return; } // the pointer is on a knob: turn it
    if (view === 'cockpit') fov = clamp(fov + e.deltaY * 0.03, 25, 100);
    else orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.001), CAM.orbitMin, 1500);
  }, { passive: false });

  // stick / pedals / throttle from keyboard, mouse stick and gamepad
  const axes = { pitch: 0, roll: 0, yaw: 0 };
  const padPrev = {};
  let rudderHold = null;
  function readControls(dt) {
    const c = fm.controls;
    const axis = (name, neg, pos, rate) => {
      const tgt = (down(...pos) && !shift ? 1 : 0) - (down(...neg) && !shift ? 1 : 0);
      axes[name] = approach(axes[name], tgt, (tgt ? rate : 5) * dt);
      return axes[name];
    };
    let pitch = axis('pitch', ['KeyW', 'ArrowUp', 'Numpad8'], ['KeyS', 'ArrowDown', 'Numpad2'], 2.5);
    let roll = axis('roll', ['KeyA', 'ArrowLeft', 'Numpad4'], ['KeyD', 'ArrowRight', 'Numpad6'], 3);
    let yaw = axis('yaw', ['KeyQ', 'KeyZ', 'Numpad0'], ['KeyE', 'KeyX', 'NumpadEnter'], 3);
    if (mouseStick) {
      const s = Math.min(innerWidth, innerHeight) * 0.3;
      roll += clamp((mouse.x - innerWidth / 2) / s, -1, 1);
      pitch += clamp((mouse.y - innerHeight / 2) / s, -1, 1);
      const el = $('stick');
      Object.assign(el.style, { width: s * 2 + 'px', height: s * 2 + 'px', margin: `${-s}px 0 0 ${-s}px` });
      Object.assign(el.firstElementChild.style, { left: clamp(mouse.x - innerWidth / 2 + s, 0, s * 2) + 'px', top: clamp(mouse.y - innerHeight / 2 + s, 0, s * 2) + 'px' });
    }
    let thr = 0, tr = 0, brake = down('KeyB', 'Period') && !ctrl ? 1 : 0;
    if (down('KeyR', 'PageUp', 'F3') && !shift) thr += 1;
    if (down('KeyF', 'PageDown', 'F2') && !shift) thr -= 1;
    if (down('KeyT', 'Home', 'Numpad1') && !shift) tr += 1;
    if (down('KeyY', 'End', 'Numpad7')) tr -= 1;
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
    if (pad) {
      const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
      roll += dz(pad.axes[0] || 0); pitch += dz(pad.axes[1] || 0); yaw += dz(pad.axes[2] || 0);
      const b = (i) => (pad.buttons[i] ? pad.buttons[i].value || (pad.buttons[i].pressed ? 1 : 0) : 0);
      thr += b(7) - b(6);
      if (b(0)) brake = 1;
      tr += b(12) - b(13);
      const edge = (i, fn) => { const on = pad.buttons[i]?.pressed; if (on && !padPrev[i]) fn(); padPrev[i] = on; };
      edge(2, toggleHook);
      edge(3, () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]));
      edge(1, () => { const r = carrier.catKey(fm); if (r) message(r.msg, 3, r.bad ? 'bad' : ''); });
      edge(9, openMenu);
      edge(5, toggleGear);
      if (combat) { edge(4, () => { const t = releaseKey(); if (t) message(t, 1.5); }); combat.padTrigger = !!pad.buttons[4]?.pressed && !safe(); }
      if (b(7) > 0.95 && !padPrev.t7) abGate = c.throttle >= MIL - 0.002;
      padPrev.t7 = b(7) > 0.95;
    }
    if (thr && ap.at) message(ap.toggleAT(), 1.5);
    if (thr) {
      let t = clamp(c.throttle + thr * 0.42 * dt, 0, 1);
      if (eng.hasAB && thr > 0 && c.throttle <= MIL && t > MIL && !abGate) t = MIL; // AB detent
      c.throttle = t;
    }
    if (tr) trim = clamp(trim + tr * 0.25 * dt, -1, 1);
    // ground auto-rudder: holds the line when no pedal input (keyboard pilots), like the MSFS assist
    const rudIn = Math.abs(yaw) > 0.05;
    const gs = Math.hypot(fm.vel[0], fm.vel[2]);
    if (fm.onGround && !fm.crashed && !rudIn && gs > 1 && !carrier.state.cat && !carrier.state.arrest) {
      const h = fm.instruments(env).heading;
      if (!rudderHold) rudderHold = h;
      const err = ((rudderHold - h + 540) % 360) - 180;
      yaw = clamp(err * 0.2 + fm.w[1] / DEG * 0.3, -1, 1);
    } else if (rudIn || !fm.onGround) rudderHold = null;
    c.brake = brake;
    c.speedbrake = isSR71 ? sbHandle : Math.max(sbHandle, aar?.apOn ? aar.ap.sb || 0 : 0) * (gearHandle ? 43 / 60 : 1);
    return { pitch: clamp(pitch, -1, 1), roll: clamp(roll, -1, 1), yaw: clamp(yaw, -1, 1), trim };
  }

  // ---------- cameras ----------
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const acPos = new THREE.Vector3();
  const lookAt = (from, to) => { camera.position.set(from[0], from[1], from[2]); camera.up.set(0, 1, 0); camera.lookAt(to[0], to[1], to[2]); };
  const floorAt = (p, h = 1) => { const g = env.groundAt(p[0], p[2]); p[1] = Math.max(p[1], (g ? g.height : 0) + h); return p; };
  function updateCamera(dt) {
    const p = fm.pos, f = fm.forward;
    acPos.set(p[0], p[1], p[2]);
    const fl = Math.hypot(f[0], f[2]) > 0.01 ? [f[0] / Math.hypot(f[0], f[2]), 0, f[2] / Math.hypot(f[0], f[2])] : [0, 0, -1];
    const menu = !$('menu').classList.contains('hidden');
    const v = menu && !flying ? 'menu' : view;
    ac.setInterior(v === 'cockpit');
    camera.near = v === 'cockpit' ? 0.03 : 0.3;
    let tf = 60;
    if (v === 'menu') {
      orbit.yaw += dt * 0.05;
      lookAt(floorAt([p[0] + Math.sin(orbit.yaw) * 28, p[1] + 5, p[2] + Math.cos(orbit.yaw) * 28], 1), [p[0], p[1] + 0.5, p[2]]);
      tf = 45;
    } else if (v === 'cockpit') {
      _q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
      _v.copy(ac.eye).applyQuaternion(_q).add(acPos);
      const vib = (fm.onGround ? Math.min(1, Math.hypot(fm.vel[0], fm.vel[2]) / 40) * 0.003 : 0) + eng.ab * 0.0006 + (Math.abs(fcs.nzF) > 6 ? 0.0006 : 0);
      camera.position.set(_v.x + (Math.random() - 0.5) * vib, _v.y + (Math.random() - 0.5) * vib, _v.z + (Math.random() - 0.5) * vib);
      // g-load head bob (head pressed down under positive g)
      const gHead = clamp((fcs.nzF - 1) * 0.004, -0.02, 0.03);
      camera.position.addScaledVector(_v.set(0, -1, 0).applyQuaternion(_q), gHead);
      // head movement: turn the head toward the look direction, lean out / forward when looking back
      const sy = Math.sin(look.yaw), back = clamp((Math.abs(look.yaw) - 1.2) / 1.2, 0, 1);
      camera.position.addScaledVector(_v.set(-sy * (0.06 + 0.08 * back), 0.02 * back, -0.05 * back - 0.03 * clamp(-look.pitch - 0.4, 0, 1)).applyQuaternion(_q), 1);
      _e.set(look.pitch, look.yaw, 0, 'YXZ');
      _q2.setFromEuler(_e);
      camera.quaternion.copy(_q).multiply(_q2);
      tf = fov;
    } else if (v === 'chase') {
      const want = [p[0] - fl[0] * CAM.chase, p[1] + CAM.chaseUp, p[2] - fl[2] * CAM.chase];
      chasePos = chasePos ? chasePos.map((x, i) => x + (want[i] - x) * (1 - Math.exp(-dt * 4))) : want;
      lookAt(floorAt([...chasePos], 1.5), [p[0] + f[0] * 6, p[1] + 1, p[2] + f[2] * 6]);
    } else if (v === 'orbit') {
      const o = orbit, c = o.ahead ? [p[0] + f[0] * o.ahead, p[1] + f[1] * o.ahead, p[2] + f[2] * o.ahead] : p; // (?oahead=6: round the canopy)
      lookAt(floorAt([c[0] + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, c[1] + Math.sin(o.pitch) * o.dist, c[2] + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist], 0.8), [c[0], c[1] + 0.5, c[2]]);
    } else if (v === 'lso' && land) {
      // B-2: spotter beside the main runway, 300 m in from the threshold
      const r = mainRwy(), t0 = world.runwayStart(r.a, r.ri, r.end, 300), h = t0.heading * DEG;
      const from = [t0.pos[0] + Math.cos(h) * 70, t0.pos[1] + 2, t0.pos[2] + Math.sin(h) * 70];
      lookAt(from, p);
      tf = clamp((2 * Math.atan(CAM.lso / Math.hypot(from[0] - p[0], from[1] - p[1], from[2] - p[2]))) / DEG, 2, 70);
    } else if (v === 'lso') {
      // LSO platform: port side aft of the landing area
      const lp = carrier.landingPoint(22, -30);
      const from = [lp.x, carrier.deckY + 2.2, lp.z];
      lookAt(from, p);
      tf = clamp((2 * Math.atan(22 / Math.hypot(from[0] - p[0], from[1] - p[1], from[2] - p[2]))) / DEG, 2, 70);
    } else if (v === 'flyby') {
      if (!flybyPos || Math.hypot(flybyPos[0] - p[0], flybyPos[2] - p[2]) > 900) {
        const sp = Math.hypot(...fm.vel), d = sp > 3 ? fm.vel.map((x) => x / sp) : f, r = fm.right;
        flybyPos = floorAt([p[0] + d[0] * 500 + r[0] * CAM.flyby, p[1] + d[1] * 500 - 3, p[2] + d[2] * 500 + r[2] * CAM.flyby], 2);
      }
      lookAt(flybyPos, p);
      tf = clamp((2 * Math.atan(CAM.flyby / Math.hypot(flybyPos[0] - p[0], flybyPos[1] - p[1], flybyPos[2] - p[2]))) / DEG, 3, 60);
    }
    if (Math.abs(camera.fov - tf) > 0.01) { camera.fov = tf; camera.updateProjectionMatrix(); }
  }

  // ---------- carrier events, LSO, warnings ----------
  function carrierEvents(dt, cv, r) {
    for (const e of carrier.events) {
      if (e.type === 'catLaunch') { sound.catapult(); launchT = simTime; fcs.launchT = 6; message('FIRLATMA!', 1.5, 'big'); }
      else if (e.type === 'catEnd') message(`Katapult bitti · ${Math.round(e.speed * KT)} kt`, 2);
      else if (e.type === 'trap') {
        sound.trap();
        const sink = Math.round(-e.sink * 196.85), lu = e.lineup;
        const grade = e.wire === carrier.L.targetWire && sink < 900 && Math.abs(lu) < 3 ? 'OK' : sink > 1100 || Math.abs(lu) > 5 ? 'NO GRADE' : 'FAIR';
        trapInfo = { wire: e.wire, sink, grade, t: simTime };
        message(`<b>${e.wire}. TEL · ${grade}</b><small>${Math.round(e.speed * KT)} kt · ${sink} ft/dk alçalma · hizalama ${lu >= 0 ? 'sağ' : 'sol'} ${Math.abs(lu).toFixed(1)} m</small>`, 5, 'big');
        fm.controls.throttle = Math.min(fm.controls.throttle, MIL);
      } else if (e.type === 'trapStop') message(`Durdun (${Math.round(e.runout)} m) — gazı rölantiye çek (F1), kancayı kaldır (K)`, 5);
      else if (e.type === 'wireRelease') message('Tel bırakıldı', 1.5);
      else if (e.type === 'shipCrash') sound.impact(1);
    }
    carrier.events.length = 0;
    // bolter: touched the deck with the hook down and no wire
    if (fm.touchdown && fm.touchdown !== lastTouch) {
      lastTouch = fm.touchdown;
      const g = env.groundAt(fm.pos[0], fm.pos[2]);
      const fpm = Math.round(fm.touchdown.vs * 196.85);
      sound.chirp(Math.min(1, -fpm / 600));
      if (g?.deck && !carrier.state.arrest && Math.hypot(fm.vel[0], fm.vel[2]) > 35) bolterT = simTime;
      else if (!g?.deck) message(`${fpm > -150 ? 'Yumuşak iniş' : fpm > -400 ? 'İniş' : 'Sert iniş'}<small>${fpm} ft/dk</small>`, 3);
    }
    if (bolterT && simTime - bolterT > 0.6) {
      if (!carrier.state.arrest && !fm.crashed) { message('BOLTER! BOLTER!<small>Tam güç, kalk ve tekrar dene</small>', 3, 'bad big'); lso('Bolter, bolter!', 2.5); }
      bolterT = 0;
    }
    // LSO calls inside 1.2 NM with gear + hook down
    if (cv.ball != null && gearHandle && !fm.onGround && cv.distTd > 60 && cv.distTd < 1.2 * NM && simTime > (carrierEvents.next || 0)) {
      let call = null;
      if (cv.distTd < 0.35 * NM && (cv.ball < -0.95 || Math.abs(cv.lineup) > 4.5) && !acls?.active) { call = 'WAVE OFF! WAVE OFF!'; carrier.waveoff = true; }
      else if (!hookHandle) call = 'Kanca aşağıda değil!';
      else if (cv.ball < -0.55) call = 'Güç! (alçaktasın)';
      else if (cv.ball > 0.6) call = 'Yüksektesin';
      else if (cv.lineup > 1.5) call = 'Sola hizalan';
      else if (cv.lineup < -1.5) call = 'Sağa hizalan';
      else if (r.alpha > onSpeed + 2.5) call = 'Yavaşsın — gaz';
      else if (r.alpha < onSpeed - 2.5) call = 'Hızlısın';
      if (call) { lso(call, 1.6); carrierEvents.next = simTime + 2.2; }
    }
    if (fm.onGround || cv.distTd < 0 || cv.distTd > 1.5 * NM) carrier.waveoff = false;
  }

  function warnings(r, agl, dt) {
    const w = [];
    let breakX = false;
    if (!fm.onGround && !fm.crashed) {
      const vs = fm.vel[1];
      const near = carrier.landingUV(fm.pos[0], fm.pos[2]);
      const landing = gearHandle && agl < 1500 / FT;
      if (vs < -5 && agl / -vs < 5 && !landing) { w.push('PULL UP'); breakX = true; sound.say('pullup', 2.4); }
      else if (!gearHandle && agl < 300 / FT && vs < -2 && r.ias < 250) { w.push('GEAR'); sound.say('warning', 5); }
      if (r.mach > (isSR71 ? 3.4 : airlift ? 0.84 : FTR ? (spec.vSpeeds?.mmo ?? 2.2) + 0.03 : 2.05)) w.push('OVERSPEED');
      if (fcs.alpha > fcs.alphaMax - 1 && r.ias < (isA400 ? 105 : isC17 ? 110 : isB2 || isSR71 ? 170 : isF117 ? 150 : 140) && !gearHandle) w.push('AOA');
      void near;
    }
    if (eng.fuel < 700) { w.push('BINGO'); sound.say('bingo', 30); }
    if (!eng.running && !eng.jfs && flying && !fm.onGround) { w.push('ENGINE'); sound.say('warning', 6); }
    if (fm.damage.engine === 'fire') w.push('FIRE');
    return { w, breakX };
  }

  // ---------- loop ----------
  const timer = new THREE.Timer();
  const dynRes = new DynRes(renderer, composer, GFX, syncSharpen); // dynamic resolution (Auto / presets)
  let fpsN = 0, fpsT = 0, frameN = 0, stickNow = null;
  // one simulation tick (input, physics, carrier, warnings); frame() renders on top of it, sim.advance() fast-forwards
  function step(dt) {
    if (msgT > 0 && msgT < 1e8 && (msgT -= dt) <= 0) $('msg').className = 'hidden';
    if (lsoT > 0 && (lsoT -= dt) <= 0) $('lso').classList.add('hidden');
    let pilot = { pitch: 0, roll: 0, yaw: 0, trim: 0 }; stickNow = pilot; // (the side stick of the cockpit follows it)
    if (!paused) {
      simTime += dt;
      stickNow = pilot = readControls(dt);
      // ACLS: a real stick input takes over; otherwise it flies at a fixed 60 Hz inside the physics loop below
      if (acls?.active && (Math.abs(pilot.pitch) > 0.3 || Math.abs(pilot.roll) > 0.3)) message(acls.disengage('Lövye hareketi — ACLS ayrıldı'), 3);
      if (acls && !acls.active) acls.fly(pilot, 0, lastCv); // panel only
      if (acls?.active && acls.out) Object.assign(pilot, acls.out); // hold its last command between its updates
      if (aar?.apOn && (Math.abs(pilot.pitch) > 0.3 || Math.abs(pilot.roll) > 0.3)) message(aar.disengageAp('Lövye hareketi — otomatik ikmal ayrıldı'), 3);
      if (aar?.apOn && aar.ap.out) Object.assign(pilot, aar.ap.out);
      if (ap.on && (Math.abs(pilot.pitch) > 0.3 || Math.abs(pilot.roll) > 0.3)) message(ap.disengage('Lövye hareketi — OTOPİLOT ayrıldı'), 3);
      if (ap.on && fm.onGround) { ap.disengage(); ap.at = false; }
      if (ap.on && ap.nav && goTo.dest) { const c = goTo.course(fm.pos[0], fm.pos[2]); if (c.dist > 1500) ap.hdg = c.brg; }
      testPilot(pilot);
      // wind (+ light turbulence)
      const w = windVec(), t = simTime, tb = 0.25 + settings.wind * 0.02;
      env.wind = [w[0] + Math.sin(t * 0.7) * tb, Math.sin(t * 1.3 + 2) * tb * 0.5, w[2] + Math.sin(t * 0.53 + 4) * tb];
      // hook / canopy animation
      st.hookPos = approach(st.hookPos, hookHandle, dt / (hookHandle ? 0.8 : 2.5));
      carrier.state.hookPos = st.hookPos;
      st.canopy = approach(st.canopy, canopyOpen, dt / 6);
      const h = 1 / 240;
      acc = Math.min(acc + dt, 0.1);
      const rho = FS.airDensity(fm.pos[1]), tK = FS.airTemp(fm.pos[1]);
      while (acc >= h) {
        if (aar?.apOn && (aarAcc += h) >= 1 / 60 - 1e-9) { aar.flyAp(aarAcc, fm.instruments(env)); aarAcc = 0; if (aar.ap?.out) Object.assign(pilot, aar.ap.out); }
        if (acls?.active && (aclsAcc += h) >= 1 / 60 - 1e-9) { acls.fly(pilot, aclsAcc, lastCv); aclsAcc = 0; if (acls.msg) { message(acls.msg, 3); acls.msg = ''; } }
        if (ap.on || ap.at) { const t = ap.fly(pilot, fm.instruments(env), h, fm.controls.throttle); if (t != null) fm.controls.throttle = t; }
        eng.update(h, fm.controls.throttle, fm.mach || 0, rho, tK);
        // C-17 thrust reversers (deployed by the aircraft on the ground: idle + speedbrake): reverse thrust, fading out
        // at walking pace so the jet does not back up
        if (isC17 && ac.revPos > 0.5 && fm.onGround && fm.jetThrust) {
          const gs = Math.hypot(fm.vel[0], fm.vel[2]), k = -0.32 * ac.revPos * Math.min(1, gs / 15);
          for (let i = 0; i < fm.jetThrust.length; i++) fm.jetThrust[i] = k * (spec.engines[i]?.maxThrust || 180000);
        }
        carrier.preStep(h, fm);
        if (carrier.state.cat) pilot.pitch = Math.min(pilot.pitch, 0);
        fcs.update(h, pilot, env, gearHandle > 0.5);
        if (flapSel !== null) fm.controls.flaps = flapSel;
        if (carrier.state.cat) fm.controls.brake = 0;
        if (fcs.tvc && eng.thrust > 0) {
          // thrust vectoring: vertical force at the nozzles (+ tvc = nose up -> force down at the tail)
          const fb = new THREE.Vector3(0, -eng.thrust * Math.sin(fcs.tvc), 0).applyQuaternion(_q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]));
          (fm.ext ||= []).push({ f: [fb.x, fb.y, fb.z], p: [0, 0.1, spec.tvc.arm] });
        }
        fm.step(h, env);
        acc -= h;
      }
      maxG = Math.max(maxG, fcs.nzF);
      // g tolerance (pilot with an anti-g suit): sustained > ~7 g greys out, then tunnels and blacks out; < -2.5 g reds out
      const nz = fcs.nzF;
      gStrain = clamp(gStrain + (nz > 6.5 ? (nz - 6.5) * 0.11 : -0.35) * dt, 0, 1.2);
      gRed = clamp(gRed + (nz < -2.2 ? (-2.2 - nz) * 0.5 : -0.6) * dt, 0, 1);
    }
    const r = fm.instruments(env);
    const eye = new THREE.Vector3().copy(ac.eye).applyQuaternion(_q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3])).add(new THREE.Vector3(...fm.pos));
    const cv = carrier.update(dt, fm, [eye.x, eye.y, eye.z], camera.position);
    lastCv = cv;
    if (!paused) carrierEvents(dt, cv, { alpha: fcs.alpha });
    // radar altitude
    const g = env.groundAt(fm.pos[0], fm.pos[2]);
    const agl = fm.pos[1] - (g ? g.height : 0) - spec.restHeight;
    const wr = warnings(r, agl, dt);
    if (mp) { if (flying) mp.start(); mp.update(dt); }
    if (combat) combat.update(paused ? 0 : dt, { agl, flying, paused, wind: env.wind });
    while (eng.events.length) message(eng.events.shift(), 1.8);
    if (aar) {
      aar.update(paused ? 0 : dt, { paused, wind: env.wind, bank: r.bank, nz: fcs.nzF, ias: r.ias });
      while (aar.msg.length) { const [t, sec] = aar.msg.shift(); message(t, sec); }
    }
    checklist.update({ parking: fm.controls.parkingBrake, canopy: canopyOpen, lights, landLight, gearHandle, trim, bay: bayOpen });
    // A400M cargo flight: delivered once stopped on the military base
    if (mission && !mission.done && flying && !paused && fm.onGround && !fm.crashed && Math.hypot(fm.vel[0], fm.vel[2]) < 1 && Math.hypot(fm.pos[0] - mission.to.x, fm.pos[2] - mission.to.z) < 2500) {
      mission.done = true;
      const t = simTime - mission.t0;
      message(`<b>KARGO TESLİM EDİLDİ</b><small>${mission.to.name} · uçuş süresi ${Math.floor(t / 60)} dk ${String(Math.round(t % 60)).padStart(2, '0')} sn · M ile rampayı aç</small>`, 12, 'big');
    }
    if (fm.crashed && !crashShown) { crashShown = true; message(`<b>KAZA</b><small>${fm.crashed} — Backspace: baştan · Esc: menü</small>`, 1e9, 'bad big'); sound.impact(1); }
    return { r, cv, agl, wr };
  }
  // visual state of the jet for ac.update (also used by sim.advance)
  function acState(r, cv, wr, cockpitData) {
    return {
        gearPos: fm.gearPos, hookPos: st.hookPos, canopy: st.canopy, sb: fm.speedbrakePos || 0, flap: fm.flap, surf: fm.surf, fcs,
        ab: eng.ab, abLit: eng.abLit, n2: eng.n2, nozzle: eng.nozzle, thrust: eng.thrust, lights: lights && eng.power, landLight: landLight && gearHandle && eng.power, power: eng.power,
        stick: stickNow, night: world.isNight, cat: carrier.state.cat, launchT: simTime - launchT, simTime, paused,
        bay: bayOpen || (combat?.bayT > 0), onGround: fm.onGround, probe: !!aar?.active && aar.mode === 'receiver', ...(aar?.acState() || {}), ladder: fm.onGround && canopyOpen && !eng.running && !eng.jfs && Math.hypot(fm.vel[0], fm.vel[2]) < 0.3, throttle: fm.controls.throttle,
        ctlState: { gearHandle, hookHandle, lights, landLight, canopyOpen, parking: fm.controls.parkingBrake, bay: bayOpen, engRunning: eng.running, jfs: eng.jfs, engStates: eng.e.map((e) => e.state), apu: eng.apu, battery: eng.battery, levers: isB2 ? eng.e.map((_, i) => eng.lever(i, fm.controls.throttle)) : null, ap: b2ap ? { on: b2ap.on, at: b2ap.at } : airlift ? { on: ap.on, at: ap.at, alt: ap.alt, hdg: ap.hdg, spd: ap.spd, vs: ap.vs, nav: ap.nav && !!goTo.dest } : null, sbHandle },
        cockpit: cockpitData ? {
          r, cas: r.mach > 1 ? casSuper(r.tas / KT, fm.pos[1]) : r.ias, eng, fcs, maxG, surf: fm.surf, flap: fm.flap, sb: fm.speedbrakePos || 0,
          throttle: fm.controls.throttle, gear: fm.gearPos, gearHandle, hook: st.hookPos, bay: bayOpen, bayPos: ac.bayPos, canopy: st.canopy,
          parking: fm.controls.parkingBrake, brake: fm.controls.brake, own: { x: fm.pos[0], z: fm.pos[2], heading: r.heading },
          carrier: { x: carrier.pos[0], z: carrier.pos[1], heading: carrier.heading, brg: cv.brg, dist: cv.dist, lineup: cv.lineup, ball: cv.ball, icls: cv.icls },
          warn: wr.w, cat: carrier.state.cat ? `${carrier.L.cats[carrier.state.cat.i].name} ${carrier.state.cat.phase.toUpperCase()}` : '', wire: carrier.state.arrest?.wire,
          wind: `${String(Math.round(windDir)).padStart(3, '0')}/${settings.wind}`, time: settings.time, simTime, weapons: combat ? combat.stores() : { aim120: 6, aim9: 2, gun: 480 },
          ccip: bomber && combat?.ccip && (ac.bayPos ?? 0) > 0.5 ? combat.ccip.pos.toArray() : null,
          b2: isB2 ? b2Data() : null, f22: fighter ? f22Data() : null, airports: FTR ? nearApts() : null,
          gw: spec.mass + (fm.massDelta || 0), doorPos: ac.doorPos, onGround: fm.onGround, hose: aar?.hose && aar?.active, wpts: airlift ? flightPlan() : null, ra: airlift ? Math.max(0, fm.pos[1] - (env.groundAt(fm.pos[0], fm.pos[2])?.height ?? 0) - spec.restHeight) * FT : undefined, flares: combat?.cm,
        } : null,
    };
  }
  // fighters: airports within 150 km for the map pages (every 2 s)
  let aptL = null, aptT = -1;
  function nearApts() { if (!aptL || Math.abs(simTime - aptT) > 2) { aptT = simTime; aptL = (world.airports || []).filter((a) => Math.hypot(a.x - fm.pos[0], a.z - fm.pos[2]) < 150000).map((a) => ({ id: a.id, x: a.x, z: a.z })); } return aptL; }
  // F-22 displays: tactical picture (4 Hz), radar tracks, missiles in the air, what is left on board
  let f22Tac = null, f22TacT = -1;
  function f22Data() {
    if (simTime - f22TacT > 0.25 || simTime < f22TacT) { f22TacT = simTime; try { f22Tac = tactical(); } catch { f22Tac = null; } }
    const C = combat, P = fm.pos, V = fm.vel, hd = Math.atan2(fm.forward[0], -fm.forward[2]) / DEG, dir = (v) => Math.atan2(v.x, -v.z) / DEG;
    const trk = (b) => { if (!b?.pos || b.alive === false) return null; const x = b.pos.x - P[0], y = b.pos.y - P[1], z = b.pos.z - P[2], d = Math.hypot(x, y, z) || 1, brg = Math.atan2(x, -z) / DEG; return { x: b.pos.x, z: b.pos.z, alt: b.pos.y * FT, hdg: dir(b.vel), kts: Math.hypot(b.vel.x, b.vel.y, b.vel.z) * KT, dist: d, brg, off: ((brg - hd + 540) % 360) - 180, el: Math.asin(y / d) / DEG, vc: -((b.vel.x - V[0]) * x + (b.vel.y - V[1]) * y + (b.vel.z - V[2]) * z) / d * KT, name: b.name, lock: b === C.lock }; };
    return { tac: f22Tac, active: !!C?.active, sel: C?.sel, ammo: C?.ammo, cm: C?.cm, kills: C?.kills, bandits: (C?.bandits || []).map(trk).filter(Boolean), lock: trk(C?.lock), seek: trk(C?.seeker),
      msl: (C?.missiles || []).filter((m) => m.pos && m.vel).map((m) => ({ x: m.pos.x, z: m.pos.z, hdg: dir(m.vel), own: !!m.owner?.isPlayer, in: !!m.target?.isPlayer, dist: Math.hypot(m.pos.x - P[0], m.pos.y - P[1], m.pos.z - P[2]) })), ap: { on: ap.on, at: ap.at, alt: ap.alt, spd: ap.spd, hdg: ap.hdg } };
  }
  // B-2 cockpit data: stores, autopilot targets, per-engine lever positions, tactical picture (refreshed ~2 Hz)
  let b2Tac = null, b2TacT = -1;
  function b2Data() {
    if (combat && (simTime - b2TacT > 0.5 || simTime < b2TacT)) { b2TacT = simTime; try { b2Tac = tactical(); } catch { b2Tac = null; } }
    const ccip = combat?.ccip && (ac.bayPos ?? 0) > 0.5 ? combat.ccip.pos.toArray() : null;
    return {
      bombs: combat?.ammo?.bomb ?? 0, bombMax: combat?.bombMax ?? 24, armed: !!ac.cockpit?.state.masterArm, ccip,
      ccipRange: ccip ? Math.hypot(ccip[0] - fm.pos[0], ccip[2] - fm.pos[2]) : 0, tac: b2Tac,
      ap: b2ap ? { on: b2ap.on, at: b2ap.at, alt: b2ap.alt, hdg: b2ap.hdg, spd: b2ap.spd } : {},
      lever: eng.e.map((_, i) => eng.lever(i, fm.controls.throttle)),
    };
  }
  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    const { r, cv, agl, wr } = step(dt);
    ac.update(dt, Object.assign(acState(r, cv, wr, view === 'cockpit' || camera.position.distanceTo(acPos) < 35), { camDist: camera.position.distanceTo(acPos) }));
    if (isSR71) {
      if (sbHandle && fm.controls.speedbrake === 0) sbHandle = 0; // chute shed / jettisoned by the aircraft
      if (ac.cockpit) { const w = waypoint(); ac.cockpit.target = w.tx != null ? { x: w.tx, z: w.tz } : null; }
    } else if (FTR && ac.cockpit) { const w = goTo.dest || (navy ? { x: carrier.pos[0], z: carrier.pos[1] } : null); if (w) ac.cockpit.target = { x: w.x, z: w.z }; else { const q = waypoint(); ac.cockpit.target = { x: q.tx, z: q.tz }; } } // TACAN
    crash.update(dt, { paused, wind: env.wind, inside: view === 'cockpit' });
    fm.events.length = 0; // consumed (crash effects keep their own seen-set)
    updateCamera(dt);
    // impact shake (stronger in the cockpit)
    if (crash.shake > 0.01 && !paused) {
      const a = crash.shake * crash.shake * (view === 'cockpit' ? 0.06 : 0.35);
      camera.position.add(_v.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a));
      camera.rotateZ((Math.random() - 0.5) * a * 0.15);
    }
    carrier.setNight(world.isNight);
    if (E && !world.onTile) world.onTile = (t) => { // finer terrain arrived under a very low jet over the coarse one: never inside a hill
      if (fm.onGround || fm.crashed || !t.contains(fm.pos[0], fm.pos[2])) return;
      const g = world.groundAt(fm.pos[0], fm.pos[2]).height + spec.restHeight + 30;
      if (fm.pos[1] < g && !carrier.groundAt(fm.pos[0], fm.pos[2])) fm.pos[1] = g;
    };
    if (E) { world.vel[0] = paused ? 0 : fm.vel[0]; world.vel[1] = paused ? 0 : fm.vel[2]; } // streaming looks ahead
    // in the cockpit the sun's shadow box shrinks around the jet: crisp canopy / glareshield shadows inside
    if (world.sun) {
      if (world.shadowExtent0 === undefined) { world.shadowExtent0 = world.shadowExtent; world.shadowBias0 = [world.sun.shadow.bias, world.sun.shadow.normalBias]; }
      const inPit = view === 'cockpit' && $('menu').classList.contains('hidden');
      const ext = inPit ? CAM.shadow : world.shadowExtent0;
      if (world.shadowExtent !== ext) {
        world.shadowExtent = ext;
        const sc = world.sun.shadow.camera;
        sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
        sc.updateProjectionMatrix();
        world.sun.shadow.bias = inPit ? -0.0002 : world.shadowBias0[0];
        world.sun.shadow.normalBias = inPit ? 0.004 : world.shadowBias0[1];
      }
    }
    // in the cockpit the (small) shadow box is centred on the pilot's eye, not the CG: the F-22's eye is 6.75 m ahead
    // of the CG, outside a 4 m box, so the office got no sun shadows at all (long jets have the same problem)
    const inPitView = view === 'cockpit' && $('menu').classList.contains('hidden');
    world.update(dt, camera, inPitView ? camera.position : acPos);
    lod.update(dt);
    updateBloom(bloom, GFX, world.isNight, eng.abLit && eng.ab > 0.05, [0.5, 0.85, 0.14, 2.2]); // burner glow keeps it on by day
    if (shafts) shafts.updateSun(camera, world);
    if (heat) {
      // hot exhaust shimmer while the engines run (stronger and longer with the burners lit)
      const run = clamp((eng.n2 - 15) / 50, 0, 1), abk = eng.abLit ? eng.ab : 0;
      heat.update(camera, run > 0 && ac.plumes ? ac.plumes.map((p) => ({ obj: p, len: 7 + abk * 14, radius: 0.55 + abk * 0.25, k: run * (0.55 + abk * 0.45) })) : null, dt);
    }
    renderer.toneMappingExposure = world.exposureK || 1; // eye adaptation (twilight / night / overcast)
    if (inPitView) { camera.updateMatrixWorld(); ac.cockpit?.dress?.update(camera); pageCab?.update(ac.body, world); }
    if (!$('menu').classList.contains('hidden')) { /* the menu covers the scene */ } else if (composer) composer.render(dt); else renderer.render(scene, camera);
    // HUD
    const inside = view === 'cockpit' && $('menu').classList.contains('hidden');
    const qinv = _q2.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]).invert();
    const air = new THREE.Vector3(fm.vel[0] - env.wind[0], fm.vel[1] - env.wind[1], fm.vel[2] - env.wind[2]).applyQuaternion(qinv);
    const cas = r.mach > 1 ? casSuper(Math.hypot(air.x, air.y, air.z), fm.pos[1]) : r.ias;
    try { hud.draw({
      hidden: (!inside && (!hudOut || view !== 'chase')) || (inside && (isB2 || isSR71)) || !eng.power || !flying || !$('menu').classList.contains('hidden') || ac.ejected,
      camera, inside, q: fm.q, pos: fm.pos, eye: ac.eye, glass: ac.cockpit?.hudOutline, off: ac.cockpit?.hudOff, glassLow: ac.cockpit?.hudLow, style: ac.cockpit?.hudStyle, scale: ac.cockpit?.hudScale, fpm: ac.cockpit?.hudFpm, night: world.isNight, airBody: [air.x, air.y, air.z], velWorld: fm.vel,
      ap: ap.on || ap.at ? { on: ap.on, at: ap.at, alt: ap.alt, spd: ap.spd } : null, wpn: fighter && combat?.active ? { name: { ir: 'SRM', rdr: 'MRM', gun: 'GUN' }[combat.sel] || '', n: combat.ammo[combat.sel] ?? 0 } : null,
      cas, mach: r.mach, alt: fm.pos[1] * FT, ralt: agl * FT < 5000 ? Math.max(0, agl * FT) : null, vs: r.vsi, heading: r.heading, pitch: r.pitch, bank: r.bank,
      g: fcs.nzF, maxG, alpha: fcs.alpha * clamp((cas - 25) / 20, 0, 1), onSpeed, n2: eng.n2, ab: eng.ab, fuel: eng.fuel * 2.20462,
      gearDown: gearHandle > 0.5, gearTransit: fm.gearPos > 0.02 && fm.gearPos < 0.98, hook: st.hookPos > 0.5, speedbrake: fm.speedbrakePos || 0,
      parking: fm.controls.parkingBrake, onGround: fm.onGround,
      carrier: land ? waypoint() : { brg: cv.brg, dist: cv.dist, icls: cv.icls, ball: cv.ball, bar: !!carrier.state.cat },
      warn: wr.w, breakX: wr.breakX,
      info: carrier.state.cat ? (carrier.state.cat.phase === 'hold' ? 'CAT HOOKED · MIL/AB · ENTER' : 'LAUNCH') : carrier.state.arrest ? `WIRE ${carrier.state.arrest.wire}` : '',
    }, dt); } catch (e) { if (!frame.hudErr) console.error('HUD:', (frame.hudErr = e).stack); } // HUD bugs must never stop the sim
    if (combat) combat.hudBox = hud?.box;
    combat?.draw(flying && $('menu').classList.contains('hidden'));
    mp?.draw(flying && $('menu').classList.contains('hidden'));
    if (!$('mapwin').classList.contains('hidden') && frameN % 3 === 0) map.draw(fm, r, goTo.dest ? { ...tactical(), target: null } : tactical());
    if (aar?.shown && flying && $('menu').classList.contains('hidden')) aar.draw(combat.g, camera, combat.cv.width, combat.cv.height);
    $('acls').classList.toggle('hidden', !acls || !flying || (!acls.active && cv.dist > 60) || !$('menu').classList.contains('hidden'));
    // g effects overlay (cockpit only): grey-out vignette closing in with strain, red-out tint
    {
      const inPit = view === 'cockpit' && flying && !fm.crashed;
      const grey = inPit ? clamp(gStrain, 0, 1) : 0, red = inPit ? gRed : 0;
      const key = grey.toFixed(2) + red.toFixed(2);
      if (key !== gfxKey) {
        gfxKey = key;
        const el = $('gfx');
        const inner = Math.round(70 - grey * 62); // % radius of the clear centre
        el.style.opacity = Math.max(grey, red) > 0.01 ? 1 : 0;
        el.style.background = red > grey
          ? `radial-gradient(circle at 50% 50%, rgba(140,0,0,${(red * 0.45).toFixed(2)}) 0%, rgba(90,0,0,${(red * 0.85).toFixed(2)}) 100%)`
          : `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${inner}%, rgba(8,8,8,${Math.min(1, grey * 1.1).toFixed(2)}) ${Math.min(100, inner + 30)}%), rgba(30,30,30,${(Math.max(0, grey - 0.7) * 2.4).toFixed(2)})`;
      }
    }
    // sound
    const gp = fm.gearPos;
    sound.update({
      n2: eng.n2, thrust01: clamp(eng.thrust / (eng.T_MIL * eng.n), 0, 1), ab: eng.ab, ias: r.ias, gs: r.gs, onGround: fm.onGround, inside, crashed: !!fm.crashed,
      gearMoving: frame.gp !== undefined && Math.abs(gp - frame.gp) > 1e-6, sbMoving: frame.sb !== undefined && Math.abs((fm.speedbrakePos || 0) - frame.sb) > 1e-6,
      aoaTone: gearHandle && !fm.onGround && !paused ? (fcs.alpha > onSpeed + 2 ? 'slow' : fcs.alpha >= onSpeed - 2 ? 'steady' : 'fast') : 0,
      stall: !fm.onGround && fcs.alpha > 26 && !paused,
    });
    if (frame.gp !== undefined && frame.gp < 0.98 && gp >= 0.98) sound.thump(0.5);
    frame.gp = gp; frame.sb = fm.speedbrakePos || 0;
    // flight-data strip, heading tape, warnings and destination banner (sim/ui/hud.js, goto.js: same as flight.html)
    {
      const open = !blocked(), strip = open && info && !fm.crashed;
      $('hud').classList.toggle('hidden', !strip);
      if (frameN % 6 === 0) {
        goTo.update(r, fm.pos[0], fm.pos[2], fm.onGround, open);
        const nb = world.nearestAirport(fm.pos[0], fm.pos[2]), na = nb?.airport;
        if (na) $('topstatus').textContent = `${ACNAME} · ${na.id} ${(nb.distance / NM).toFixed(1)} nm · ${fmtTime(settings.time)} · rüzgâr ${String(Math.round(windDir)).padStart(3, '0')}/${settings.wind}`;
        const sr = strip && $('hud').querySelector('.hud-strip')?.getBoundingClientRect();
        combat.padB = sr && sr.right > innerWidth - 250 ? Math.max(0, innerHeight - sr.top - 24) : 0;
        if (strip) {
          flightHud ||= new FlightHud($('hud'), { jet: true, engLabel: 'Motor' });
          const n = eng.e.map((e) => e.n2 ?? eng.n2), h2 = n.length >> 1, avg = (a) => a.reduce((q, v) => q + v, 0) / (a.length || 1);
          fuelCap = Math.max(fuelCap, eng.fuel * 2.20462);
          flightHud.update({ ...r, ias: cas, agl: agl * FT, n1: n.length > 1 ? [avg(n.slice(0, h2)), avg(n.slice(h2))] : [n[0], n[0]], engines: n.map((v) => ({ n1: v })), singleEngine: n.length === 1, fuelTotalLbs: eng.fuel * 2.20462, engineRunning: eng.running, stallWarning: !fm.onGround && fcs.alpha > 26,
            ap: { on: ap.on || !!acls?.active || !!aar?.apOn, lateral: ap.on ? (goTo.dest ? 'HEDEF' : 'YÖN') : 'OTO', vertical: ap.on ? 'İRTİFA' : '' } }, {
            c: fm.controls, near: na ? { id: na.id, dist: nb.distance / NM, brg: (Math.atan2(na.x - fm.pos[0], -(na.z - fm.pos[2])) / DEG + 360) % 360 } : null,
            retract: true, gearPos: fm.gearPos ?? 1, flapFrac: fm.flap || 0, flapDeg: 0, flapLabel: spec.hook ? ['Kanca', hookHandle ? 'aşağı' : 'yukarı'] : ['Fren', `${Math.round((fm.speedbrakePos || 0) * 100)}%`],
            sb: 0, gearWarn: !gearHandle && !fm.onGround && agl * FT < 700 && cas < 200 && r.vsi < -200, paused, fuelCap, apHint: 'Shift+O' });
        }
      }
    }
    frameN++;
    fpsN++;
    dynRes.update(timer.getDelta?.() ?? dt, paused || !$('menu').classList.contains('hidden'));
    if ((fpsT += dt) > 0.5) {
      $('fps').classList.toggle('hidden', !settings.fpsShow);
      $('fps').textContent = `${Math.round(fpsN / fpsT)} fps`; fpsN = fpsT = 0;
    }
    if (params.has('frames') && frameN >= +params.get('frames')) {
      renderer.setAnimationLoop(null);
      console.log(`shot: ias ${r.ias.toFixed(0)} alt ${(fm.pos[1] * FT).toFixed(0)} pitch ${r.pitch.toFixed(1)} gnd ${fm.onGround} crash ${fm.crashed} cat ${carrier.state.cat?.phase} wire ${carrier.state.arrest?.wire} deck ${carrier.deckY.toFixed(2)}`);
      if (params.has('post')) canvas.toBlob((b) => fetch('/__shot', { method: 'POST', body: b }));
    }
  }

  // tactical layer for the map: carrier, bases + flak, drop zones, bandits, tanker, steering target
  function tactical() {
    const t = {}, P = fm.pos;
    const near = (list) => list.map((o) => ({ o, d: Math.hypot(o.x - P[0], o.z - P[2]) })).sort((a, b) => a.d - b.d)[0]?.o;
    if (!land) t.carrier = { x: carrier.pos[0], z: carrier.pos[1], heading: carrier.heading, finalHdg: (carrier.heading - carrier.L.angle + 360) % 360 };
    const B = combat?.bases;
    if (B?.bases) {
      if (airlift) t.dzs = B.bases.map((b) => ({ name: b.name, x: b.x, z: b.z, done: b.dz?.done, got: b.dz?.got || 0 }));
      else if (isSR71) t.bases = B.bases.map((b) => ({ name: b.name + (b.photo?.done ? ' · FOTO ✓' : ''), x: b.x, z: b.z, alive: !b.photo?.done, left: null }));
      else t.bases = B.bases.map((b) => ({ name: b.name, x: b.x, z: b.z, alive: b.alive, left: b.targets.filter((x) => x.alive).length }));
      t.flak = B.targets.filter((x) => x.kind === 'aa').map((x) => ({ x: x.pos.x, z: x.pos.z, alive: x.alive, range: 7500 }));
      if (isSR71) for (const b of B.bases) t.flak.push({ x: b.x, z: b.z, alive: true, range: 45000 });
    }
    t.bandits = (combat?.bandits || []).filter((b) => b.alive).map((b) => ({ x: b.pos.x, z: b.pos.z, hdg: Math.atan2(b.vel.x, -b.vel.z), name: b.name, player: !!b.remote }));
    const TK = { start: 'motor', taxiOut: 'taksi', roll: 'kalkış', climb: 'tırmanış', join: 'buluşmaya', track: 'ikmal rotası', rtb: 'üsse dönüş', approach: 'yaklaşma', final: 'son yaklaşma', rollout: 'iniş', taxiIn: 'taksi', parked: 'park' };
    if (aar?.mode === 'receiver' && aar.tk && !(E && aar.tk.phase === 'parked')) t.tanker = { x: aar.tk.pos.x, z: aar.tk.pos.z, hdg: aar.tk.hdg * DEG, status: TK[aar.tk.phase] || aar.tk.phase };
    // steering target
    if (mission && !mission.done) t.target = { x: mission.to.x, z: mission.to.z, label: mission.to.id };
    else if (airlift && t.dzs) { const d = near(t.dzs.filter((x) => !x.done)); if (d) t.target = { x: d.x, z: d.z, label: d.name }; }
    else if (t.bases) { const b = near(t.bases.filter((x) => x.alive)); if (b) t.target = { x: b.x, z: b.z, label: b.name }; }
    else if (aar?.active && t.tanker) t.target = { x: t.tanker.x, z: t.tanker.z, label: 'TANKER' };
    else if (t.bandits.length) { const b = near(t.bandits); t.target = { x: b.x, z: b.z, label: b.name || 'Haydut' }; }
    else if (t.carrier) t.target = { x: t.carrier.x, z: t.carrier.z, label: 'CVN-78' };
    return t;
  }

  // A400M flight plan for the FMS / ND pages: the cargo flight's base, the open drop zones, the airfields
  function flightPlan() {
    const out = [];
    if (mission && !mission.done) out.push({ name: mission.to.id, x: mission.to.x, z: mission.to.z });
    if (combat.active && combat.bases?.bases) for (const b of combat.bases.bases) if (!b.dz?.done) out.push({ name: b.name.replace(' ', ''), x: b.x, z: b.z });
    if (milBase && !out.some((p) => p.name === milBase.id)) out.push({ name: milBase.id, x: milBase.x, z: milBase.z });
    const r = mainRwy();
    out.push({ name: r.a.id, x: r.a.x, z: r.a.z });
    return out;
  }
  // land aircraft: HUD steerpoint = the cargo flight's base, the nearest open drop zone, or the main airport
  function waypoint() {
    let t = null, label = 'APT';
    if (mission && !mission.done) { t = mission.to; label = 'BASE'; }
    else if ((airlift || isSR71) && combat.active && combat.bases?.bases.length) {
      const open = combat.bases.bases.filter((b) => (isSR71 ? !b.photo?.done : !b.dz.done)).sort((a, b) => Math.hypot(a.x - fm.pos[0], a.z - fm.pos[2]) - Math.hypot(b.x - fm.pos[0], b.z - fm.pos[2]));
      if (open[0]) { t = open[0]; label = open[0].name.replace(' ', ''); }
    }
    if (!t) { const r = mainRwy(); t = r.a; }
    const dx = t.x - fm.pos[0], dz = t.z - fm.pos[2];
    return { brg: ((Math.atan2(dx, -dz) / DEG) + 360) % 360, dist: Math.hypot(dx, dz) / NM, icls: null, ball: null, bar: false, label, tx: t.x, tz: t.z };
  }

  // supersonic CAS (Rayleigh pitot) for the HUD
  function casSuper(tas, h) {
    const a = FS.speedOfSound(h), M = tas / a, p = FS.airPressure(h);
    const p02 = p * Math.pow((1.2 * M * M), 3.5) * Math.pow(6 / (7 * M * M - 1), 2.5);
    const qc = p02 - p;
    return 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 2 / 7) - 1)) * KT;
  }

  // dev: scripted tests (?test=cat|trap)
  function testPilot(p) {
    if (window.simPilot) { window.simPilot(p); return; } // dev: a script flies (flight figures, tests)
    const t = params.get('test');
    if (!t) return;
    if (t === 'cat') {
      if (simTime > 1 && simTime < 1.1) fm.controls.throttle = 1;
      if (simTime > 3 && carrier.state.cat?.phase === 'hold') carrier.catKey(fm);
      if (!fm.onGround && fm.pos[1] * FT > 300 && gearHandle) toggleGear();
    }
    if (t === 'trap') {
      // approach autopilot for tests: flight path from the ICLS glide slope, AoA with the throttle, lineup with bank
      const cv = carrier.update(0, fm, fm.pos, camera.position);
      if (cv.icls && !fm.onGround) {
        const r = fm.instruments(env), hs = Math.hypot(fm.vel[0], fm.vel[2]);
        const gamma = Math.atan2(fm.vel[1], hs) / DEG;
        const above = cv.icls.gs * 0.7; // deg above the glide path
        const gCmd = -carrier.L.glide - clamp(above * 1.5, -3, 3);
        p.pitch = clamp((gCmd - gamma) * 0.05 - fm.w[0] * 0.25, -0.5, 0.5);
        const bankCmd = clamp(-cv.lineup * 6, -15, 15);
        p.roll = clamp((bankCmd - r.bank) * 0.03, -0.4, 0.4);
        testPilot.thr = clamp((testPilot.thr ?? 0.35) + ((fcs.alpha - onSpeed) * 0.04 + (gCmd - gamma) * 0.01) * (1 / 30), 0, 0.77);
        fm.controls.throttle = testPilot.thr;
      }
      if (carrier.state.arrest?.stopped) fm.controls.throttle = 0;
    }
    if (!testPilot.t || simTime - testPilot.t > 1) {
      testPilot.t = simTime;
      const r = fm.instruments(env);
      console.log(`test t=${simTime.toFixed(1)} ias=${r.ias.toFixed(0)} alt=${(fm.pos[1] * FT).toFixed(0)} pitch=${r.pitch.toFixed(1)} a=${fcs.alpha.toFixed(1)} gnd=${fm.onGround} cat=${carrier.state.cat?.phase} wire=${carrier.state.arrest?.wire} crash=${fm.crashed}`);
    }
  }

  // ---------- go ----------
  applyEnv();
  startFlight();
  // stable light count + every texture / program ready before the first frame (no freeze on the first view switch)
  progress(1, 'Grafikler hazırlanıyor…');
  new LightPin(scene, { fixed: true });
  // the world's late state first (environment map, shadow lights, nearby objects): it is part of every program's variant
  { const t0 = performance.now(), at = new THREE.Vector3(...fm.pos); camera.position.copy(at); camera.updateMatrixWorld();
    for (let i = 0; i < 40 && performance.now() - t0 < 2500; i++) { world.update(0.016, camera, at); if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0)); } }
  console.log(`warm-up ${(await warmUp(renderer, scene, camera, composer)).toFixed(0)} ms`);
  if (!params.has('nowarm')) warmViews(camera, ac, () => (composer ? composer.render(0) : renderer.render(scene, camera)));
  $('loading').classList.add('hidden');
  if (params.has('auto')) { flying = true; paused = false; } else openMenu();
  renderer.setAnimationLoop(frame);
  window.sim = { mp, picker, goTo, ap, apKey, THREE, renderer, composer, dynRes, GFX, scene, camera, world, heat, fm, fcs, eng, carrier, ac, settings, combat, acls, aar, crash, lod, setView, startFlight, dbg: () => ({ simTime, paused, msgT, frameN, flying }),
    E, SITES, begin, tactical, advance: (sec, h = 1 / 30) => { for (let t = 0; t < sec; t += h) { const S = step(h); ac.update(h, acState(S.r, S.cv, S.wr, false)); crash.update(h, { wind: env.wind }); fm.events.length = 0; } return sim.dbg(); }, /* dev: fast-forward without rendering */ setLook: (y, p, f) => { look = { yaw: y, pitch: p }; if (f) fov = f; }, setOrbit: (y, p, d) => { orbit.yaw = y; orbit.pitch = p; if (d) orbit.dist = d; } };
}

// open water for the ship: deep sea within ~25 km of the main airport, with a clear 16 km approach astern
function findCarrierSpot(world) {
  const apt = longestRunway(world).a;
  const deep = (x, z, r) => {
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2, rr = k ? r : 0;
      if (world.terrainHeight(x + Math.cos(a) * rr, z + Math.sin(a) * rr) > -25) return false;
    }
    return true;
  };
  let best = null;
  for (let R = 9000; R <= 26000 && !best; R += 2500) {
    for (let k = 0; k < 36 && !best; k++) {
      const a = (k / 36) * Math.PI * 2, x = apt.x + Math.cos(a) * R, z = apt.z + Math.sin(a) * R;
      if (Math.abs(x) > 34000 || Math.abs(z) > 34000 || !deep(x, z, 900)) continue;
      // heading: pick one with open water 16 km astern along the landing line
      for (let h = 0; h < 360; h += 15) {
        const back = (h + 180 - 9) * DEG;
        let ok = true;
        for (let d = 1000; d <= 16000 && ok; d += 1500) {
          const px = x + Math.sin(back) * d, pz = z - Math.cos(back) * d;
          if (Math.abs(px) > 40000 || Math.abs(pz) > 40000 || world.terrainHeight(px, pz) > -5) ok = false;
        }
        if (ok) { best = { x, z, heading: h }; break; }
      }
    }
  }
  return best || { x: apt.x + 15000, z: apt.z, heading: 270 };
}
// Türkiye: longest runway of the base, landing / take-off end with the lower terrain on both sides
function bestEnd(world, a) {
  let ri = 0;
  a.runways.forEach((r, i) => { if (r.surface !== 'grass' && (a.runways[ri].surface === 'grass' || r.length > a.runways[ri].length)) ri = i; });
  const cost = (end) => {
    const p = world.runwayStart(a, ri, end, 0), h = p.heading * DEG;
    let app = 0, dep = 0;
    for (let d = 1500; d < 15000; d += 500) {
      app = Math.max(app, (world.terrainHeight(p.pos[0] - Math.sin(h) * d, p.pos[2] + Math.cos(h) * d) - p.pos[1]) / d);
      const q = d + a.runways[ri].length;
      dep = Math.max(dep, (world.terrainHeight(p.pos[0] + Math.sin(h) * q, p.pos[2] - Math.cos(h) * q) - p.pos[1]) / d);
    }
    return app + dep * 0.7;
  };
  return { a, r: a.runways[ri], ri, end: cost(1) < cost(0) - 0.004 ? 1 : 0 };
}
function longestRunway(world) {
  let best = null;
  for (const a of world.airports) if (a.id !== 'XMIL') a.runways.forEach((r, ri) => { if (r.surface !== 'grass' && (!best || r.length > best.r.length)) best = { a, r, ri, end: 0 }; });
  return best;
}

main().catch((e) => { console.error(e); $('loaderr').textContent = 'Yükleme hatası:\n' + (e.stack || e.message || e); });
