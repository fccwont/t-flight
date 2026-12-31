// T-Flight 3D: renderer, main loop, controls, cameras, menus, checklist, HUD, map and sound.
// See sim/CONTRACT.md for how World, Aircraft and Systems plug together.
import * as THREE from 'three';
import { resolveGfx, createRenderer, createComposer, updateBloom, DITHER, DynRes, trimShadowCasters, LightPin, warmUp, warmViews } from './world/gfx.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Turbulence, gustSigma, Head, Chase, Hands, roughness } from './feel.js';
import { createSunShafts } from './world/post.js';
import { World } from './world/World.js';
import { Aircraft } from './aircraft/Aircraft.js';
import { LIVERIES, CARRIERS, playerLiveries, resolveLivery, turkishLiveryFor } from './aircraft/liveries.js';
import { ModelCockpit } from './aircraft/modelCockpit.js';
import { C172FGCockpit } from './aircraft/c172/c172FGCockpit.js';
import { Systems } from './systems/Systems.js';
import { Sound } from './ui/sound.js';
import { Callouts } from './ui/callouts.js';
import { MapView } from './ui/map.js';
import { Checklist, JET_GUIDES, JET_GUIDE_ALIASES } from './ui/checklist.js';
import { Lesson737 } from './ui/lesson737.js';
import { standStarts, standName } from './world/stands.js';
import { ApproachAssist, AutopilotWindow, runwayOk, trimAirStart } from './ui/autopilot.js';
import { Menus, makeDraggable, fmtTime } from './ui/menus.js';
import { FlightHud } from './ui/hud.js';
import { TwinHud } from './ui/twinHud.js';
import { applyIcons } from './ui/icons.js';
import { GoTo } from './ui/goto.js';
import { Multiplayer, mpMode, setMpMode } from './net/multiplayer.js';
import { openLobby } from './net/lobby.js';
import { ContactShadow } from './world/contact.js';
// The Learjet 35A modules (./systems/jet/JetSystems.js, ./aircraft/jet/JetAircraft.js) are imported dynamically below.

const FS = window.FS;
const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180, KT = 1.94384, FT = 3.28084, NM = 1852;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const params = new URLSearchParams(location.search);
// World: ?world=earth|island, else the menu's last choice (localStorage tflight.world), else Türkiye (the real-world
// scenery) when it is installed (scenery/earth/index.json lists tiles), else the island
// installed = index.json (developer tree) or any scenery pack (scenery/earth/packs.json + packs/<id>.json, tiles.js)
const EARTH_OK = await import('./world/earth/tiles.js').then((m) => m.TileSet.index(new URL('../scenery/earth/', import.meta.url).href)).then((j) => !!(j && j.tiles && j.tiles.length)).catch(() => false);
window.__earthMissing = !EARTH_OK; // (menu: the Türkiye button is disabled)
const WORLD = (() => {
  const q = params.get('world'), saved = localStorage.getItem('tflight.world');
  const w = q === 'earth' || q === 'island' ? q : saved === 'earth' || saved === 'island' ? saved : EARTH_OK ? 'earth' : 'island';
  return w === 'earth' && !EARTH_OK ? 'island' : w;
})();

// ---------- Settings (persisted) ----------
const load = (k, d) => Object.assign(d, JSON.parse(localStorage.getItem(k) || '{}'));
const settings = load('tflight.settings2', {
  aircraft: 'c172', startKey: '', state: 'cold', quality: 'auto', renderScale: 'auto', fpsShow: true, time: 10.5, clouds: 'scattered', cloudBase: 1500, visibility: 40000, windDir: 0, windKt: 6, turbulence: 2,
});
const prefs = load('tflight.prefs', { volume: 0.6, fov: 68, lookSens: 1, yokeSens: 1, exposure: 1, hud: false, autoRudder: true, headMove: 1 });
for (const k of ['time', 'cloudBase', 'visibility', 'windDir', 'windKt', 'turbulence']) if (params.has(k)) settings[k] = +params.get(k);
// graphics v2 (presets auto/low/medium/high/ultra): the old automatic default 'medium' becomes 'Auto' once
if (!settings.gfxv) { if (settings.quality === 'medium') settings.quality = 'auto'; settings.gfxv = 2; }
for (const k of ['state', 'quality', 'clouds', 'aircraft', 'renderScale']) if (params.has(k)) settings[k] = params.get(k);
// airliner livery per aircraft (settings.liveries[model]): 'auto' (a Turkish carrier - THY / AJet / Pegasus / SunExpress
// / Corendon, by airport - from a Turkish airport, LT**, of the earth world; else the model's default) | a livery id of
// sim/aircraft/liveries.js. ?livery=<id|carrier> overrides it for this load.
const LIVERY_AC = Object.keys(LIVERIES);
settings.liveries ||= {};
if (settings.livery && settings.livery !== 'auto' && !settings.liveryv2) { for (const k of LIVERY_AC) settings.liveries[k] = settings.livery; }
settings.liveryv2 = 1;
const liveryFor = (startKey, model = settings.aircraft) => { const id = liveryPick(startKey, model); return playerLiveries(model).some((l) => l.id === id) ? id : 'default'; };
const liveryPick = (startKey = settings.startKey, model = settings.aircraft) => {
  if (!LIVERY_AC.includes(model)) return 'default';
  const want = (params.get('livery') || settings.liveries[model] || 'auto').toLowerCase();
  if (want !== 'auto') return resolveLivery(model, want)?.id || 'default';
  const sk = String(startKey || ''), icao = (sk.match(/^([A-Z]{4})/i) || [])[1] || (/^air:bosphorus/i.test(sk) ? 'LTBA' : '');
  return WORLD === 'earth' && /^LT/i.test(icao) ? turkishLiveryFor(model, icao) : 'default';
};
const GFX = resolveGfx(settings), TIER = GFX.tier; // TIER: world / aircraft quality ('low' | 'medium' | 'high')
// Aircraft: 'c172' (default) | 'lj35'. Changing it needs a page reload (like the graphics quality).
const AIRCRAFT = {
  c172: { name: 'Cessna 172SP', checklist: 'Cessna 172SP Checklist' },
  sf50: { name: 'Cirrus Vision Jet', checklist: 'Cirrus Vision Jet Checklist' },
  g120tp: { name: 'Grob G 120TP', checklist: 'Grob G 120TP Checklist' },
  sr22: { name: 'Cirrus SR22', checklist: 'Cirrus SR22 Checklist' },
  pa18: { name: 'Piper Super Cub', checklist: 'Super Cub Checklist' },
  g115: { name: 'Grob G 115E Tutor', checklist: 'Grob Tutor Checklist' },
  cap10: { name: 'CAP 10C', checklist: 'CAP 10C Checklist' }, ea300: { name: 'Extra 300L', checklist: 'Extra 300L Checklist' },
  lj35: { name: 'Learjet 35A', checklist: 'Learjet 35A Checklist' },
  c402: { name: 'Cessna 402C', checklist: 'Cessna 402C Checklist' },
  b58: { name: 'Beechcraft Baron 58', checklist: 'Baron 58 Checklist' },
  b350: { name: 'Beechcraft King Air 350', checklist: 'King Air 350 Checklist' },
  b737: { name: 'Boeing 737-800', checklist: 'Boeing 737-800 Checklist' },
  an225: { name: 'Antonov An-225 Mriya', checklist: 'Antonov An-225 Checklist' },
  concorde: { name: 'Concorde', checklist: 'Concorde Checklist' },
  b779: { name: 'Boeing 777-9', checklist: 'Boeing 777-9 Checklist' },
  b77f: { name: 'Boeing 777F', checklist: 'Boeing 777F Checklist' },
  b744: { name: 'Boeing 747-400', checklist: 'Boeing 747-400 Checklist' },
  a380: { name: 'Airbus A380-800', checklist: 'Airbus A380 Checklist' },
  a320: { name: 'Airbus A320-200', checklist: 'Airbus A320 Checklist' },
};
if (!AIRCRAFT[settings.aircraft]) settings.aircraft = 'c172';
const auto = params.has('auto');
// set by the flight configuration when "Uçuşa Başla" needed a reload (other aircraft / quality): fly right after loading
let autoFly = false;
try { autoFly = sessionStorage.getItem('tflight.autofly') === '1'; sessionStorage.removeItem('tflight.autofly'); } catch { /* storage blocked */ }
const saveSettings = () => {
  localStorage.setItem('tflight.settings2', JSON.stringify(settings));
  localStorage.setItem('tflight.prefs', JSON.stringify(prefs));
};
const worldName = () => (WORLD !== 'earth' ? 'Tenby Takımadaları' : /^LG[A-Z]{2}\b/.test(settings.startKey || '') ? 'Yunanistan' : 'Türkiye'); // where the chosen start lies
function brandAircraft(kind) {
  const n = AIRCRAFT[kind].name;
  document.title = `T-Flight 3D — ${n}`;
  // jets share the help rows / loading art of the Learjet ('ac-lj35'); the 737 adds its own class
  document.body.classList.toggle('ac-lj35', kind !== 'c172');
  document.body.classList.toggle('ac-b737', kind === 'b737');
  document.body.classList.toggle('ac-concorde', kind === 'concorde');
  document.body.classList.toggle('ac-b779', kind === 'b779');
  document.body.classList.toggle('ac-b77f', kind === 'b77f');
  document.body.classList.toggle('ac-b744', kind === 'b744');
  document.body.classList.toggle('ac-a380', kind === 'a380');
  document.body.classList.toggle('ac-a320', kind === 'a320');
  document.body.classList.toggle('ac-c172', kind === 'c172');
  document.body.classList.toggle('ac-c402', kind === 'c402');
  document.body.classList.toggle('ac-b58', kind === 'b58');
  document.body.classList.toggle('ac-b350', kind === 'b350');
  document.body.classList.toggle('ac-sf50', kind === 'sf50');
  document.body.classList.toggle('ac-g120tp', kind === 'g120tp');
  document.body.classList.toggle('ac-sr22', kind === 'sr22');
  document.body.classList.toggle('ac-pa18', kind === 'pa18');
  document.body.classList.toggle('ac-g115', kind === 'g115');
  for (const k of ['cap10', 'ea300']) document.body.classList.toggle('ac-' + k, kind === k);
  document.body.classList.toggle('ac-an225', kind === 'an225');
  for (const id of ['load-tag', 'home-tag']) if ($(id)) $(id).textContent = `${n} · ${worldName()}`;
  if ($('checktitle')) $('checktitle').textContent = AIRCRAFT[kind].checklist;
}
brandAircraft(settings.aircraft);
// Reload with the saved settings (strip URL overrides that would undo the user's choice) and fly right away.
function reloadAndFly() {
  try { sessionStorage.setItem('tflight.autofly', '1'); } catch { /* storage blocked */ }
  const u = new URL(location.href);
  for (const k of ['aircraft', 'quality', 'state', 'start', 'livery', 'clouds', 'time', 'cloudBase', 'visibility', 'windDir', 'windKt', 'turbulence', 'auto', 'ui']) u.searchParams.delete(k);
  if (u.href === location.href) location.reload();
  else location.replace(u.href);
}

// (some loaders report in English: shown in Turkish on the loading screen)
const LOAD_TR = { 'Loading textures': 'Dokular yükleniyor', 'Generating terrain': 'Arazi oluşturuluyor', Terrain: 'Arazi', Airports: 'Havalimanları',
  Navaids: 'Seyrüsefer yardımcıları', Clouds: 'Bulutlar', Sky: 'Gökyüzü', Water: 'Deniz', Forests: 'Ormanlar', 'Land cover': 'Arazi örtüsü',
  'Roads & towns': 'Yollar ve yerleşimler', Ready: 'Hazır' };
function progress(f, text) {
  if (params.has('loadprof')) console.log(`LOADPROF ${Math.round(performance.now())} ${f.toFixed(3)} ${text || ''}`);
  if (text) text = LOAD_TR[text] ?? text;
  $('bar').firstElementChild.style.width = Math.round(f * 100) + '%';
  if ($('ld-pct')) $('ld-pct').textContent = Math.round(f * 100) + '%';
  if (text) $('loadtext').textContent = text;
}

// loading screen: rotating tips, aircraft art
const LOAD_TIPS = [
  'İpucu: Kokpitte şalterlere tıklayabilir, kolları sürükleyebilir veya fare tekerleğiyle çevirebilirsin.',
  'İpucu: K tuşu kontrol listesini açar; sıradaki adımın kokpitteki yerini sarı çerçeveyle gösterir.',
  'İpucu: O tuşuyla otopilot ve yaklaşma asistanı: pisti seç, seni kademe kademe piste hizalasın.',
  'İpucu: Shift+P ile pushback çağırırsın, Q / E ile kuyruğu yönlendirirsin.',
  'İpucu: Shift+G yer hizmetlerini açar: yakıt, merdiven ve otobüs, ikram, bagaj.',
  'İpucu: Learjet\'te J tuşu koltuk değiştirir: kaptan, yardımcı pilot ve yolcu kabini.',
  'İpucu: Space ile fare-yoke modu (X-Plane gibi); sağ tık sürükleyerek etrafa bakabilirsin.',
  'İpucu: I tuşu kokpitte de uçuş verisi panelini açar; C ile görünüm değiştirirsin.',
];
function loadingArt(aircraft) {
  const el = $('loading');
  if (!el) return;
  el.querySelector('.ld-img').style.backgroundImage = `url(assets/ui/load/${aircraft}.jpg)`;
  let i = Math.floor(Math.random() * LOAD_TIPS.length);
  const show = () => { if ($('ld-tip')) $('ld-tip').textContent = LOAD_TIPS[i++ % LOAD_TIPS.length]; };
  show();
  const t = setInterval(() => (el.classList.contains('hidden') ? clearInterval(t) : show()), 5000);
}

async function main() {
  applyIcons();
  loadingArt(settings.aircraft);
  // ---------- Renderer ----------
  const canvas = $('view');
  const renderer = createRenderer(canvas, GFX);
  renderer.toneMappingExposure = prefs.exposure;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 120000);
  scene.add(camera);

  let composer = null, bloom = null, gradePass = null, shafts = null;
  // keep the sharpening texel size in sync with the actual render resolution
  const syncSharpen = () => {
    if (!gradePass) return;
    const pr = renderer.getPixelRatio();
    gradePass.uniforms.uTexel.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr));
    gradePass.uniforms.uSharp.value = 0.35 + 0.9 * Math.max(0, 1 - GFX.scale); // more when upscaling (dynamic resolution)
  };
  {
    ({ composer, bloom } = createComposer(renderer, scene, camera, GFX, { shafts: GFX.shafts ? createSunShafts() : null }));
    shafts = GFX.shafts ? composer.passes.find((p) => p.uniforms?.uSun) : null;
    // last pass: CAS sharpening + dither (no colour grade; the tone curve is in world/gfx.js)
    gradePass = new ShaderPass({
      uniforms: { tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / innerWidth, 1 / innerHeight) }, uSharp: { value: 0.35 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uSharp; uniform vec2 uTexel; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          // contrast-adaptive sharpening (CAS-like): sharpen less where local contrast is already high (no halos)
          vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb, so = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
          vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
          vec3 mn = min(c.rgb, min(min(n, so), min(e, w))), mx = max(c.rgb, max(max(n, so), max(e, w)));
          vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
          c.rgb = clamp(c.rgb + uSharp * amp * (4.0 * c.rgb - n - so - e - w) * 0.25, 0.0, 1.0);
          ${DITHER}
          gl_FragColor = c;
        }`,
    });
    composer.addPass(gradePass);
  }
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    composer?.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    syncSharpen();
  });

  // ---------- World, flight model, systems, aircraft ----------
  progress(0.02, WORLD === 'earth' ? 'Sahne yükleniyor…' : 'Takımadalar oluşturuluyor…');
  // ?world=earth: real-world scenery tiles (sim/world/earth, docs/EARTH_WORLD.md); default = the island world
  const world = WORLD === 'earth' ? new (await import('./world/earth/EarthWorld.js')).EarthWorld({ renderer, scene, camera, quality: TIER, gfx: GFX })
    : new World({ renderer, scene, camera, quality: TIER, gfx: GFX });
  await world.init((f, t) => progress(0.02 + f * 0.7, t));
  let aircraft = settings.aircraft, fm = null, sys = null, ac = null, mc = null, jetError = null, pushback = null;
  const sp0 = params.get('start'), sk0 = String(settings.startKey || '');
  const livery = liveryFor(sp0 && /^[a-z]{4}$/i.test(sp0) ? sp0 : /^air:/.test(sk0) || world.airports.some((a) => a.id === sk0.split(':')[0]) ? sk0 : world.airports[0]?.id);
  if (aircraft === 'lj35' || aircraft === 'sr22' || aircraft === 'pa18' || aircraft === 'g115' || aircraft === 'cap10' || aircraft === 'ea300' || aircraft === 'g120tp' || aircraft === 'sf50' || aircraft === 'c402' || aircraft === 'b58' || aircraft === 'b350' || aircraft === 'b737' || aircraft === 'an225' || aircraft === 'concorde' || aircraft === 'b779' || aircraft === 'b77f' || aircraft === 'b744' || aircraft === 'a380' || aircraft === 'a320') {
    // Learjet 35A / Boeing 737-800: own flight-model spec, systems and aircraft (with its own cockpit). Loaded
    // dynamically so a missing or broken jet module can never break the Cessna: on any error we fall back to the C172.
    try {
      const b737 = aircraft === 'b737', an225 = aircraft === 'an225', conc = aircraft === 'concorde', b779 = aircraft === 'b779', b77f = aircraft === 'b77f', b744 = aircraft === 'b744', a380 = aircraft === 'a380', a320 = aircraft === 'a320', c402 = aircraft === 'c402', b58 = aircraft === 'b58', b350 = aircraft === 'b350', sf50 = aircraft === 'sf50', g120 = aircraft === 'g120tp', sr22 = aircraft === 'sr22', pa18 = aircraft === 'pa18', g115 = aircraft === 'g115', cap10 = aircraft === 'cap10', ea300 = aircraft === 'ea300', jspec = sr22 ? FS.SR22 : pa18 ? FS.PA18 : g115 ? FS.G115 : cap10 ? FS.CAP10 : ea300 ? FS.EA300 : g120 ? FS.G120TP : sf50 ? FS.SF50 : c402 ? FS.C402 : b58 ? FS.B58 : b350 ? FS.B350 : b737 ? FS.B737 : an225 ? FS.AN225 : conc ? FS.CONCORDE : b779 ? FS.B779 : b77f ? FS.B77F : b744 ? FS.B744 : a380 ? FS.A380 : a320 ? FS.A320 : FS.LJ35;
      progress(0.75, `${AIRCRAFT[aircraft].name} hazırlanıyor…`);
      if (!jspec) throw new Error(`flight/${aircraft}.js yüklenmedi`);
      const [{ JetSystems }, { JetAircraft }, b7] = await Promise.all([import('./systems/jet/JetSystems.js'), import('./aircraft/jet/JetAircraft.js'), sr22 ? import('./aircraft/sr22/SR22Aircraft.js') : pa18 ? import('./aircraft/pa18/PA18Aircraft.js') : g115 ? import('./aircraft/g115/G115Aircraft.js') : cap10 ? import('./aircraft/cap10/CAP10Aircraft.js') : ea300 ? import('./aircraft/ea300/EA300Aircraft.js') : g120 ? import('./aircraft/g120tp/G120TPAircraft.js') : sf50 ? import('./aircraft/sf50/SF50Aircraft.js') : c402 ? import('./aircraft/c402/C402Aircraft.js') : b58 ? import('./aircraft/b58/B58Aircraft.js') : b350 ? import('./aircraft/b350/B350Aircraft.js') : b737 ? (/[?&]b737model=max/.test(location.search) ? import('./aircraft/b737/B737Aircraft.js') : import('./aircraft/b737/B737FgAircraft.js')) : an225 ? (/[?&]an225model=fg/.test(location.search) ? import('./aircraft/an225/An225FgAircraft.js') : import('./aircraft/an225/An225Aircraft.js')) : conc ? import('./aircraft/concorde/ConcordeAircraft.js') : b779 ? import('./aircraft/b779/B779Aircraft.js') : b77f ? import('./aircraft/b77f/B77FAircraft.js') : b744 ? import('./aircraft/b744/B744Aircraft.js') : a380 ? import('./aircraft/a380/A380Aircraft.js') : a320 ? import('./aircraft/a320/A320Aircraft.js') : null]);
      fm = new FS.FlightModel(jspec);
      sys = cap10 ? new (await import('./systems/single/CAP10Systems.js')).CAP10Systems(fm, world) : ea300 ? new (await import('./systems/single/EA300Systems.js')).EA300Systems(fm, world) : g115 ? new (await import('./systems/single/TutorSystems.js')).TutorSystems(fm, world) : sr22 || pa18 ? new (await import('./systems/single/PistonSingleSystems.js')).PistonSingleSystems(fm, world) : c402 ? new (await import('./systems/twin/PistonTwinSystems.js')).PistonTwinSystems(fm, world) : b58 ? new (await import('./systems/twin/B58Systems.js')).B58Systems(fm, world) : b350 ? new (await import('./systems/twin/B350Systems.js')).B350Systems(fm, world) : g120 ? new (await import('./systems/jet/TurbopropSystems.js')).TurbopropSystems(fm, world) : sf50 ? new (await import('./systems/jet/SingleJetSystems.js')).SingleJetSystems(fm, world) : new JetSystems(fm, world);
      ac = cap10 || ea300 ? new (b7.CAP10Aircraft || b7.EA300Aircraft)({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : g115 ? new b7.G115Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER }) : sr22 || pa18 ? new (b7.SR22Aircraft || b7.PA18Aircraft)({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : g120 ? new b7.G120TPAircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : sf50 ? new b7.SF50Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER })
        : c402 ? new b7.C402Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER })
        : b58 ? new b7.B58Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER })
        : b350 ? new b7.B350Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : b737 ? new (b7.B737FgAircraft || b7.B737Aircraft)({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : an225 ? new (b7.An225Aircraft || b7.An225FgAircraft)({ renderer, scene, world, systems: sys, fm, quality: TIER })
        : conc ? new b7.ConcordeAircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : b779 ? new b7.B779Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : b77f ? new b7.B77FAircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : b744 ? new b7.B744Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : a380 ? new b7.A380Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : a320 ? new b7.A320Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER, livery })
        : new JetAircraft({ renderer, scene, world, systems: sys, fm, quality: TIER });
      await ac.load((f, t) => progress(0.75 + f * 0.25, t));
      try {
        const { Pushback } = await import('./aircraft/jet/pushback.js');
        if (!fm.spec.taildragger) pushback = new Pushback({ scene, fm, world, message: (...a) => message(...a) }); // taildraggers have no nose wheel for the tug
      } catch (e) { console.warn('pushback disabled', e); }
    } catch (e) {
      console.error(`${aircraft} could not be loaded, falling back to the Cessna 172:`, e);
      jetError = e;
      if (ac?.root) scene.remove(ac.root);
      try { ac?.dispose?.(); } catch { /* best effort */ }
      fm = sys = ac = null;
      aircraft = settings.aircraft = 'c172';
      brandAircraft('c172');
    }
  }
  if (aircraft === 'c172') {
    fm = new FS.FlightModel(FS.C172);
    sys = new Systems(fm, world);
    progress(0.75, 'Cessna hazırlanıyor…');
    ac = new Aircraft({ renderer, scene, world, systems: sys, fm, quality: TIER });
    await ac.load((f, t) => progress(0.75 + f * 0.23, t));
    // Interior from the Cessna 172 glTF model (made clickable by modelCockpit.js); procedural cockpit as fallback
    if (params.get('cockpit') !== 'procedural') {
      try {
        // default: the FlightGear c172p cabin (sim/aircraft/c172/c172FGCockpit.js); ?cockpit=model = the older
        // Sketchfab interior (modelCockpit.js), also the fallback if the FG cabin fails to load
        if (params.get('cockpit') !== 'model') {
          try {
            mc = new C172FGCockpit({ ac, sys, fm, world });
            await mc.load((f, t) => progress(0.98 + f * 0.02, t));
          } catch (e) {
            console.warn('FG C172 cockpit unavailable, using the model cockpit:', e);
            try { mc?.root?.parent?.remove(mc.root); } catch { /* best effort */ }
            mc = null;
          }
        }
        if (!mc) {
          mc = new ModelCockpit({ ac, sys, fm, world });
          await mc.load((f, t) => progress(0.98 + f * 0.02, t));
        }
      } catch (e) {
        console.warn('Model cockpit unavailable, using the procedural one:', e);
        mc = null;
      }
    }
  }
  // tiny parts stop casting shadows on the cheaper presets (draw calls in every shadow map; again once late parts load)
  const trimShadows = () => { for (const r of [ac?.root, mc?.root]) if (r) trimShadowCasters(r, GFX); };
  trimShadows(); setTimeout(trimShadows, 8000);
  // exterior paint look (clear-coat paint, metal / chrome / rubber split, baked vertex AO, sky reflections): paintLook.js
  try {
    const extRoot = aircraft === 'c172' ? ac.ext?.root : ac.model;
    // (the Learjet glb carries its cabin too: only its exterior materials)
    const only = aircraft === 'lj35' ? /^(Fuselage|Nose_Door|Wingpod|Tail_Texture|Landing_Gear|Wheel_Metal|Rubber|Deicing|Fan_Blades|Titanium|Nacelle|Antenna|Glossy_Red|Sky_Blue|Crimson_Red|Clear_Glass)/ : null;
    if (extRoot) (await import('./aircraft/paintLook.js')).applyPaintLook(extRoot, { renderer, kind: aircraft, only });
  } catch (e) { console.warn('paintLook failed', e); }
  const isJet = aircraft !== 'c172', isB737 = aircraft === 'b737', isAN225 = aircraft === 'an225', isConcorde = aircraft === 'concorde', isB779 = aircraft === 'b779' || aircraft === 'b77f', isB77F = aircraft === 'b77f', isB744 = aircraft === 'b744', isA380 = aircraft === 'a380', isA320 = aircraft === 'a320', isHeavy = isB737 || isAN225 || isConcorde || isB779 || isB744 || isA380 || isA320;
  const isB350 = aircraft === 'b350', isTprop = aircraft === 'g120tp' || isB350; // turboprops on the jet code path (own sound, no spoilers, no jet call-outs)
  const isSingle = aircraft === 'sr22' || aircraft === 'pa18' || aircraft === 'g115' || aircraft === 'cap10' || aircraft === 'ea300'; // piston singles on the jet code path (piston HUD, own sound, mixture keys, fixed gear)
  const isTwin = aircraft === 'c402' || aircraft === 'b58'; // piston twin on the jet code path (own HUD, sound, mixture + propeller keys, no spoilers / reversers)
  const spec = fm.spec;
  const flapNotches = spec.flapNotches || FS.C172.flapNotches, flapMaxDeg = spec.flapMaxDeg ?? 30;
  const vSpd = spec.vSpeeds || {};
  // the jet owns its cockpit (ac.pointer / ac.guide); the Cessna uses the model cockpit (or the procedural one)
  const cockpit = () => mc || (isJet ? ac : ac.cockpit);
  // checklist guide → cockpit highlight; jet guides may list fallback ids ('Battery|BAT'), tried in turn
  const guideAny = (spec) => {
    if (!spec || !String(spec).includes('|')) return cockpit()?.guide(spec) ?? null;
    for (const id of String(spec).split('|')) {
      const wp = cockpit()?.guide(id);
      if (wp) return wp;
    }
    return null;
  };
  progress(1, 'Hazır');

  const sound = isSingle ? new (await import('./ui/singleSound.js')).SingleSound(aircraft === 'sr22' || aircraft === 'ea300' ? { cylinders: 6, blades: 3 } : { cylinders: 4, blades: aircraft === 'g115' ? 3 : 2 }) : isTwin ? new (await import('./ui/twinSound.js')).TwinSound() : isTprop ? new (await import('./ui/turbopropSound.js')).TurbopropSound(isB350 ? { props: 2, blades: 4, npMax: 1700 } : {}) : new Sound({ jet: isJet });
  const callouts = isJet && !isSingle && !isTwin && !isTprop ? new Callouts(sound, { spec: fm.spec || {}, airbus: /^a3/.test(aircraft) }) : null;
  sound.volume = prefs.volume;
  const mapView = new MapView($('map'), world);
  mapView.traffic = () => mp?.mapList() || [];
  // other aircraft (Türkiye only: the airliner models belong to that world)
  let traffic = null;
  if (WORLD === 'earth' && !params.has('notraffic')) import('./world/traffic.js').then(async ({ AirTraffic }) => { const t = new AirTraffic({ world, scene, density: prefs.traffic ?? 1 }); await t.load(); mapView.traffic = () => (mp ? [...t.list, ...mp.mapList()] : t.list); traffic = t; window.sim && (window.sim.traffic = t); }).catch((e) => console.warn('traffic', e));
  const checklist = new Checklist({ tabs: $('checktabs'), body: $('checkbody'), sys, fm, aircraft, spec });
  const env = { wind: [0, 0, 0], groundAt: (x, z) => world.groundAt(x, z) };

  // ---------- Start positions: ramps (parking stands), runways, approaches, in flight ----------
  // Built per aircraft: the jet only gets airports / runways it can use (paved, ≥ 1500 m) and its own air start.
  const hdgOf = (dx, dz) => ((Math.atan2(dx, -dz) / DEG) + 360) % 360;
  const startCache = {};
  const startsFor = (kind) => startCache[kind] || (startCache[kind] = buildStarts(kind));
  function buildStarts(kind) {
    const jetSpec = kind === 'sr22' ? FS.SR22 : kind === 'pa18' ? FS.PA18 : kind === 'g115' ? FS.G115 : kind === 'cap10' ? FS.CAP10 : kind === 'ea300' ? FS.EA300 : kind === 'g120tp' ? FS.G120TP : kind === 'sf50' ? FS.SF50 : kind === 'c402' ? FS.C402 : kind === 'b58' ? FS.B58 : kind === 'b350' ? FS.B350 : kind === 'b737' ? FS.B737 : kind === 'an225' ? FS.AN225 : kind === 'concorde' ? FS.CONCORDE : kind === 'b779' ? FS.B779 : kind === 'b77f' ? FS.B77F : kind === 'b744' ? FS.B744 : kind === 'a380' ? FS.A380 : kind === 'a320' ? FS.A320 : kind === 'lj35' ? { jet: true } : null;
    const big = kind === 'an225' || kind === 'b779' || kind === 'b77f' || kind === 'b744' || kind === 'a380'; // 88 m / 72 m span: every other stand, well clear of parked aircraft
    const starts = [];
    for (const a of world.airports) {
      const okRwy = a.runways.map((r, ri) => ri).filter((ri) => runwayOk(jetSpec, a.runways[ri]));
      if (!okRwy.length) continue; // nothing this aircraft can take off from
      starts.push(...standStarts(world, a, big));
      // contact gates with a passenger bridge (the nose wheel on the stand point, like the parked airliners)
      if (kind !== 'c172' && kind !== 'sr22' && kind !== 'pa18' && kind !== 'g115' && kind !== 'cap10' && kind !== 'ea300' && kind !== 'lj35' && kind !== 'sf50' && kind !== 'g120tp' && kind !== 'c402' && kind !== 'b58' && kind !== 'b350' && kind !== 'b77f' && kind !== 'an225') {
        const gs = (a._stands || []).filter((q) => q.start === (big ? 'G' : 'g')), ng = Math.abs((jetSpec?.gear || []).find((q) => q.steer)?.pos[2] || 0);
        (gs.length || big ? gs : (a._stands || []).filter((q) => q.start === 'G')).forEach((st, i) => starts.push({ key: `${a.id}:gate:${i + 1}`, kind: 'ramp', a, title: `Körüklü kapı ${standName(st.name) || i + 1}`, sub: `${a.id} terminal`, pos: [st.x - Math.sin(st.heading * DEG) * ng, 0, st.z + Math.cos(st.heading * DEG) * ng], heading: st.heading }));
      }
      a.runways.forEach((r, ri) => {
        if (!okRwy.includes(ri)) return;
        r.ends.forEach((name, end) => {
          const p = world.runwayStart(a, ri, end, 25);
          starts.push({ key: `${a.id}:rwy:${name}`, kind: 'runway', a, ri, end, title: `Pist ${name}`, sub: `${r.surface === 'grass' ? 'çim' : 'asfalt'}, ${Math.round(r.length)} m`, pos: p.pos, heading: p.heading });
        });
      });
      for (const nv of world.navaids.filter((q) => q.type === 'ILS' && q.airport === a.id)) {
        const rw = a.runways.find((r) => r.ends.includes(nv.runway));
        if (rw && !runwayOk(jetSpec, rw)) continue;
        const th = nv.threshold || [nv.x, nv.elev, nv.z], c = nv.course * DEG;
        if (kind === 'b737' && !starts.some((q) => q.lesson)) {
          starts.push({ key: `${a.id}:lesson:${nv.id}`, kind: 'ils', lesson: 'landing', a, n: nv, title: 'İniş kursu (adım adım)', sub: `ILS ${nv.id} · 12 NM, 3000 ft · elle iniş + puan`,
            pos: [th[0] - Math.sin(c) * 600, 0, th[2] + Math.cos(c) * 600], heading: nv.course, dist: +(params.get('ldist') || 12) * NM, altAgl: +(params.get('lalt') || 3000), gearUp: true, flaps: 5 / 40, ias: 210 });
        }
        starts.push({ key: `${a.id}:ils:${nv.id}`, kind: 'ils', a, n: nv, title: `ILS ${nv.id} · 5 NM`, sub: `${nv.freq.toFixed(2)} MHz, kurs ${String(Math.round(nv.course)).padStart(3, '0')}°`,
          pos: [th[0] - Math.sin(c) * 600, 0, th[2] + Math.cos(c) * 600], heading: nv.course });
      }
      const fri = okRwy[0];
      const p0 = world.runwayStart(a, fri, 0, 0);
      starts.push({ key: `${a.id}:final`, kind: 'final', a, ri: fri, title: `3 NM final · Pist ${a.runways[fri].ends[0]}`, sub: 'görerek yaklaşma', pos: p0.pos, heading: p0.heading });
    }
    if (world.airStarts) { starts.push(...world.airStarts.map((q) => ({ ...q }))); return starts; } // earth world: its own air start(s)
    starts.push(kind === 'concorde'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL550 süpersonik seyir', sub: 'Mach 2.0 · takımadaların üzerinde', aptSub: 'FL550 · Mach 2.0, takımadaların üzerinde' }
      : kind === 'a380'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL370 seyir', sub: 'Mach 0.85 · takımadaların üzerinde', aptSub: 'FL370 · Mach 0.85, takımadaların üzerinde' }
      : kind === 'a320'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL370 seyir', sub: 'Mach 0.78 · takımadaların üzerinde', aptSub: 'FL370 · Mach 0.78, takımadaların üzerinde' }
      : kind === 'b744'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL350 seyir', sub: 'Mach 0.85 · takımadaların üzerinde', aptSub: 'FL350 · Mach 0.85, takımadaların üzerinde' }
      : kind === 'b77f'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL350 seyir', sub: 'Mach 0.84 · takımadaların üzerinde', aptSub: 'FL350 · Mach 0.84, takımadaların üzerinde' }
      : kind === 'b779'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL370 seyir', sub: 'Mach 0.85 · takımadaların üzerinde', aptSub: 'FL370 · Mach 0.85, takımadaların üzerinde' }
      : kind === 'b737' || kind === 'an225'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL300 seyir', sub: '280 kt · takımadaların üzerinde', aptSub: 'FL300 · 280 kt, takımadaların üzerinde' }
      : kind === 'sr22'
      ? { key: 'air', kind: 'cruise', a: null, title: '8.000 ft seyir', sub: '155 kt · takımadaların üzerinde', aptSub: '8.000 ft · 155 kt, takımadaların üzerinde' }
      : kind === 'pa18'
      ? { key: 'air', kind: 'cruise', a: null, title: '3.000 ft seyir', sub: '85 kt · takımadaların üzerinde', aptSub: '3.000 ft · 85 kt, takımadaların üzerinde' }
      : kind === 'cap10'
      ? { key: 'air', kind: 'cruise', a: null, title: '5.000 ft akrobasi', sub: '130 kt · takımadaların üzerinde', aptSub: '5.000 ft · 130 kt, takımadaların üzerinde' }
      : kind === 'ea300'
      ? { key: 'air', kind: 'cruise', a: null, title: '5.000 ft akrobasi', sub: '160 kt · takımadaların üzerinde', aptSub: '5.000 ft · 160 kt, takımadaların üzerinde' }
      : kind === 'g115'
      ? { key: 'air', kind: 'cruise', a: null, title: '5.000 ft akrobasi', sub: '115 kt · takımadaların üzerinde', aptSub: '5.000 ft · 115 kt, takımadaların üzerinde' }
      : kind === 'g120tp'
      ? { key: 'air', kind: 'cruise', a: null, title: '8.000 ft akrobasi', sub: '170 kt · takımadaların üzerinde', aptSub: '8.000 ft · 170 kt, takımadaların üzerinde' }
      : kind === 'sf50'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL310 seyir', sub: '300 kt · takımadaların üzerinde', aptSub: 'FL310 · 300 kt, takımadaların üzerinde' }
      : kind === 'c402'
      ? { key: 'air', kind: 'cruise', a: null, title: '9.000 ft seyir', sub: '160 kt · takımadaların üzerinde', aptSub: '9.000 ft · 160 kt, takımadaların üzerinde' }
      : kind === 'b58'
      ? { key: 'air', kind: 'cruise', a: null, title: '8.000 ft seyir', sub: '165 kt · takımadaların üzerinde', aptSub: '8.000 ft · 165 kt, takımadaların üzerinde' }
      : kind === 'b350'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL180 seyir', sub: '210 kt · takımadaların üzerinde', aptSub: 'FL180 · 210 kt, takımadaların üzerinde' }
      : kind === 'lj35'
      ? { key: 'air', kind: 'cruise', a: null, title: 'FL250 seyir', sub: '280 kt · takımadaların üzerinde', aptSub: 'FL250 · 280 kt, takımadaların üzerinde' }
      : { key: 'air', kind: 'cruise', a: null, title: '4.500 ft seyir', sub: 'takımadaların üzerinde', aptSub: '4.500 ft, takımadaların üzerinde' });
    return starts;
  }
  const starts = startsFor(aircraft);
  // multiplayer (civil room): on while sessionStorage 'tflight.mp' = civil; the menu switches it
  let mp = null;
  const mpSync = () => {
    const on = mpMode() === 'civil';
    if (mp && !on) { mp.stop(); mp = null; }
    if (!mp && on) mp = new Multiplayer({ room: 'civil', scene, camera, renderer, world, ac: aircraft, skin: LIVERY_AC.includes(aircraft) ? liveryFor() : 'default',
      self: () => ({ pos: fm.pos, q: fm.q, vel: fm.vel, h: fm.spec?.restHeight ?? 1.2, onGround: fm.onGround, crashed: !!fm.crashed, paused, gear: fm.gearPos ?? 1, ab: 0 }),
      env: { get: () => Object.fromEntries(['time', 'clouds', 'cloudBase', 'visibility', 'windDir', 'windKt', 'turbulence'].map((k) => [k, settings[k]])), set: (e) => { Object.assign(settings, e); menus.sync(); applyEnvironment(); } } });
    document.body.classList.toggle('mp-civil', on);

  };
  // ?start=ils | final | cruise | ramp | runway | <airport id> | <index>
  const sp = params.get('start');
  if (sp) {
    const i = isNaN(+sp) ? starts.findIndex((s) => (sp === 'lesson' ? !!s.lesson : s.kind === sp) || s.a?.id === sp.toUpperCase() || (sp === 'cruise' && s.kind === 'cruise')) : +sp;
    if (starts[i]) settings.startKey = starts[i].key;
  }
  if (!starts.some((s) => s.key === settings.startKey)) settings.startKey = (starts.find((s) => s.kind === 'ramp') || starts[0]).key;
  const currentStart = () => starts.find((s) => s.key === settings.startKey) || starts[0];
  const liveryAtLoad = liveryFor(); // the menu reloads the page when its choice (or a Turkish start) resolves differently

  // ---------- State ----------
  let view = params.get('view') || 'cockpit';
  let paused = true, flightActive = false, mouseYoke = false, airT = 0, simTime = 0; // airT = seconds since the wheels left the ground
  // camera distances scale with the airframe (Learjet: 14.8 m long vs 8.3 m)
  const CAM = isA380 ? { chase: 122, chaseUp: 22, menu: 132, menuUp: 14, orbit: 132, orbitMin: 48, tower: 105, flyby: 140, shadow: 6, shadowAtEye: true }
    : isB744 ? { chase: 105, chaseUp: 18, menu: 115, menuUp: 12, orbit: 115, orbitMin: 40, tower: 92, flyby: 125, shadow: 6, shadowAtEye: true }
    : isB779 ? { chase: 110, chaseUp: 18, menu: 120, menuUp: 12, orbit: 120, orbitMin: 42, tower: 95, flyby: 130, shadow: 6, shadowAtEye: true }
    : isConcorde ? { chase: 88, chaseUp: 13, menu: 95, menuUp: 9, orbit: 95, orbitMin: 30, tower: 75, flyby: 100, shadow: 6, shadowAtEye: true }
    : isAN225 ? { chase: 125, chaseUp: 24, menu: 140, menuUp: 16, orbit: 140, orbitMin: 48, tower: 110, flyby: 150, shadow: 6, shadowAtEye: true }
    : isB737 || isA320 ? { chase: 64, chaseUp: 12, menu: 72, menuUp: 9, orbit: 72, orbitMin: 24, tower: 55, flyby: 75, shadow: 6, shadowAtEye: true }
    : isSingle ? { chase: 15, chaseUp: 3.4, menu: 17.5, menuUp: 2.8, orbit: 17, orbitMin: 6, tower: 15, flyby: 21, shadow: 5, shadowAtEye: true }
    : isB350 ? { chase: 27, chaseUp: 5.8, menu: 31, menuUp: 4.6, orbit: 31, orbitMin: 10, tower: 25, flyby: 33, shadow: 5, shadowAtEye: true }
    : isTprop ? { chase: 16, chaseUp: 3.6, menu: 19, menuUp: 3, orbit: 19, orbitMin: 6, tower: 16, flyby: 22, shadow: 5, shadowAtEye: true }
    : aircraft === 'sf50' ? { chase: 18, chaseUp: 4, menu: 21, menuUp: 3.2, orbit: 21, orbitMin: 7, tower: 18, flyby: 24, shadow: 5, shadowAtEye: true }
    : isTwin ? { chase: 21, chaseUp: 4.6, menu: 24, menuUp: 3.6, orbit: 24, orbitMin: 8, tower: 20, flyby: 27, shadow: 5, shadowAtEye: true }
    : isJet ? { chase: 26, chaseUp: 5.6, menu: 30, menuUp: 4.5, orbit: 30, orbitMin: 10, tower: 24, flyby: 32, shadow: aircraft === 'lj35' ? 5 : 9, shadowAtEye: aircraft === 'lj35' }
    : { chase: 17, chaseUp: 4.2, menu: 20, menuUp: 3.2, orbit: 20, orbitMin: 7, tower: 16, flyby: 22, shadow: 7 };
  // default cockpit look-down: the Learjet panel sits lower below the eye (ac.viewPitch, −12°) than the Cessna's
  // (the Cessna's FG cabin sets its own: mc.viewPitch, the six-pack in view)
  const LOOK_PITCH = isJet && Number.isFinite(ac.viewPitch) ? ac.viewPitch : Number.isFinite(mc?.viewPitch) ? mc.viewPitch : -0.08;
  let look = { yaw: +(params.get('lyaw') ?? 0), pitch: +(params.get('lpitch') ?? LOOK_PITCH) }, fov = +(params.get('fov') ?? prefs.fov), orbit = { yaw: +(params.get('oyaw') ?? 2.5), pitch: +(params.get('opitch') ?? 0.15), dist: +(params.get('odist') ?? CAM.orbit) };
  let lesson = null; // 737 landing course (sim/ui/lesson737.js)
  let chasePos = null, flybyPos = null, lastTouchdown = null, msgTimer = 0, lastFlap = 0, startHeading = 0;
  // Jet: start trims (optional spec.startTrim from the physics owner), tire height, reverse-thrust state
  const jetTrim = Object.assign({ takeoff: 0.1, approach: 0.05, cruise: 0.03 }, spec.startTrim || {});
  const gearH = isJet ? spec.restHeight ?? -Math.min(...spec.gear.map((g) => g.pos[1])) - 0.04 : 1.28;
  const notch = (deg) => flapNotches.reduce((b, n) => (Math.abs(n * flapMaxDeg - deg) < Math.abs(b * flapMaxDeg - deg) ? n : b), 0);
  // true airspeed (m/s) for an indicated (calibrated) airspeed at altitude, compressible (jet speeds)
  const tasFor = (kias, h) => {
    const cas = kias / KT;
    if (!FS.airPressure || !FS.speedOfSound) return cas / Math.sqrt(FS.airDensity(h) / 1.225);
    const qc = 101325 * (Math.pow(1 + 0.2 * (cas / 340.294) ** 2, 3.5) - 1);
    return Math.sqrt(5 * (Math.pow(qc / FS.airPressure(h) + 1, 2 / 7) - 1)) * FS.speedOfSound(h);
  };
  let revOn = false, revWarned = false, jetN1avg = 0;
  const gearHandleDown = () => (sys.state.gear?.handle ?? ((fm.controls.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP')) === 'DOWN';
  function setGear(down) {
    fm.controls.gear = down ? 1 : 0;
    try { sys.set('gear.handle', down ? 'DOWN' : 'UP'); } catch (e) { void e; }
  }

  function applyEnvironment() {
    env.rain = settings.clouds === 'overcast' ? 0.3 : 0; // wet runway → less tire grip
    world.setEnvironment({
      time: settings.time, clouds: settings.clouds, cloudBase: settings.cloudBase, visibility: settings.visibility,
      rain: settings.clouds === 'overcast' ? 0.3 : 0, windDir: settings.windDir, windKt: settings.windKt,
    });
  }

  function startFlight(announce = true) {
    const s = currentStart();
    pushback?.reset(); services?.reset();
    const c = fm.controls;
    Object.assign(c, { pitch: 0, roll: 0, yaw: 0, brake: 0, flaps: 0 });
    const gearDown0 = s.kind !== 'cruise' && !s.gearUp;
    let airPlace = null; // jet air starts: (pitch) => fm back into the start state, for the trim solver
    if (isJet) { c.gear = gearDown0 ? 1 : 0; c.speedbrake = 0; }
    if (s.kind === 'ramp' || s.kind === 'runway') {
      const g = world.groundAt(s.pos[0], s.pos[2]).height;
      fm.reset([s.pos[0], g + gearH, s.pos[2]], s.heading, 0, true, spec.restPitch || 0);
      sys.reset(settings.state);
      c.trim = isJet ? jetTrim.takeoff : 0.1;
      if (isHeavy && s.kind === 'runway') { c.flaps = spec.takeoffFlap ?? 0; fm.flap = c.flaps; }
      c.parkingBrake = settings.state === 'cold' || s.kind === 'ramp';
    } else if (s.kind === 'ils' || s.kind === 'final') {
      let th, crs, dist;
      if (s.kind === 'ils') {
        th = s.n.threshold || [s.n.x, s.n.elev, s.n.z];
        crs = s.n.course;
        dist = s.dist ?? 5 * NM;
      } else {
        const p = world.runwayStart(s.a, s.ri ?? 0, 0, 0);
        th = p.pos; crs = p.heading; dist = 3 * NM;
      }
      const h = crs * DEG, dir = [Math.sin(h), 0, -Math.cos(h)];
      const pos = [th[0] - dir[0] * dist, s.altAgl ? th[1] + s.altAgl / FT : th[1] + Math.tan(3 * DEG) * (dist + 300) + 15, th[2] - dir[2] * dist];
      sys.reset('air');
      if (isConcorde) { try { sys.set('fuel.totalLbs', 20000 / 0.45359237); } catch (e) { void e; } } // arrival: ~110 t, below MLW
      if (isJet) {
        // stabilised approach: gear down, flaps 20 (ILS, 5 NM) / 40 (3 NM final), Vref + 10
        c.flaps = s.flaps ?? (spec.approachFlaps ? (s.kind === 'ils' ? spec.approachFlaps.gs : spec.approachFlaps.final) : notch(s.kind === 'ils' ? 20 : 40));
        const v = tasFor(s.ias ?? (vSpd.vref ?? 125) + 10, pos[1]);
        airPlace = (p) => { fm.reset(pos, crs, v, false, p, -3); fm.flap = c.flaps; };
        airPlace(2);
        c.trim = jetTrim.approach;
      } else {
        fm.reset(pos, crs, 75 / KT, false, 1, -3);
        c.flaps = 1 / 3;
        fm.flap = c.flaps;
        c.throttle = 0.42;
        c.trim = 0.05;
      }
      c.parkingBrake = false;
      if (s.kind === 'ils') {
        sys.set('nav1.active', s.n.freq);
        sys.set('nav1.obs', s.n.course);
        sys.set('ap.hdgBug', Math.round(s.n.course));
      }
    } else {
      const a = s.pos ? { x: s.pos[0] + 6000, z: s.pos[2] - 9000 } : world.airports[0]; // earth air starts carry their own position
      sys.reset('air');
      if (isJet) {
        // FL250 (737: FL300), 280 KIAS, clean; Concorde: FL550 Mach 2.0 mid-cruise (fuel 60 t -> ~150 t, visor up)
        const altFt = s.altFt ?? spec.air?.alt ?? (isTwin ? 9000 : isConcorde ? 55000 : isB77F ? 35000 : isB779 || isA380 || isA320 ? 37000 : isB744 ? 35000 : isHeavy ? 30000 : 25000), alt = altFt / FT, v = spec.air ? tasFor(altFt < 12000 ? Math.min(250, spec.air.ias) : spec.air.ias, alt) : isTwin ? tasFor(160, alt) : altFt < 20000 ? tasFor(isConcorde ? 330 : 250, alt) /* (over the Bosphorus at 3000 ft: not at cruise speed) */ : isConcorde ? 2.0 * FS.speedOfSound(alt) : isA320 ? 0.78 * FS.speedOfSound(alt) : isB77F ? 0.84 * FS.speedOfSound(alt) : isB779 || isB744 || isA380 ? 0.85 * FS.speedOfSound(alt) : tasFor(280, alt);
        if (isConcorde) { try { sys.set('fuel.totalLbs', 60000 / 0.45359237); } catch (e) { void e; } }
        airPlace = (p) => fm.reset([a.x - 6000, alt, a.z + 9000], 20, v, false, p, 0);
        airPlace(2);
        Object.assign(c, { trim: jetTrim.cruise, parkingBrake: false });
        sys.set('ap.hdgBug', 20);
        sys.set('ap.altTarget', altFt);
      } else {
        fm.reset([a.x - 6000, (s.altFt ?? 4500) / FT, a.z + 9000], 20, 105 / KT, false, 2, 0);
        Object.assign(c, { throttle: 0.75, trim: 0.03, parkingBrake: false });
        sys.set('ap.hdgBug', 20);
        sys.set('ap.altTarget', s.altFt ?? 4500);
      }
    }
    if (isJet) {
      // gear already where the handle is (no 7 s transit at the start), speedbrake stowed, reversers stowed
      setGear(gearDown0);
      fm.gearPos = gearDown0 ? 1 : 0;
      c.speedbrake = 0;
      if ('speedbrakePos' in fm) fm.speedbrakePos = 0;
      revOn = false;
      if (sys.state.engine?.reverse) sys.set('engine.reverse', 0);
      // air start: solve attitude, stabilizer trim and thrust so the jet starts stabilised hands-off
      if (airPlace) {
        try {
          trimAirStart({ fm, sys, env, pitch0: 2, place: (p) => { airPlace(p); fm.gearPos = gearDown0 ? 1 : 0; if ('speedbrakePos' in fm) fm.speedbrakePos = 0; } });
        } catch (e) { console.warn('jet trim solver:', e); }      }
    }
    if (!isJet || s.kind === 'ramp' || s.kind === 'runway') sys.set('engine.throttle', c.throttle);
    fm.power = c.throttle;
    startHeading = fm.instruments(env).heading;
    if (!params.has('lpitch')) look = { yaw: 0, pitch: LOOK_PITCH };
    chasePos = flybyPos = null;
    lastTouchdown = null;
    airT = 0; hands.reset();
    mapView.trail = [];
    checklist.reset();
    assist.stop();
    ac.resetDamage?.();
    if (fm.events) fm.events.length = 0;
    head.reset(); crashAt = 0; crashReported = false; maxG = 0; impactMax = 0; shake = 0;
    $('crashwin').classList.add('hidden');
    hideMessage();
    if (lesson) { if (s.lesson) lesson.begin(s); else lesson.end(); }
    if (!announce) return;
    const ground = s.kind === 'ramp' || s.kind === 'runway';
    if (ground && settings.state === 'cold') {
      message(`<b>${s.a.id} · ${s.title}</b><br><small>Uçak tamamen kapalı (Cold &amp; Dark). Kontrol listesini takip ederek ${isAN225 ? 'altı motoru' : isConcorde || isB744 || isA380 ? 'dört motoru' : isJet && aircraft !== 'sf50' && !isSingle && (!isTprop || isB350) ? 'iki motoru' : 'motoru'} kokpitten çalıştır — K</small>`, 9, 'big');
      showWin('checkwin', true);
    } else message(`<b>${s.a ? s.a.id + ' · ' : ''}${s.title}</b>`, 3, 'big');
  }

  // Turn the pilot's head toward a cockpit control (checklist "show me")
  let lookTarget = null;
  checklist.onLocate = (prefix) => {
    if (view !== 'cockpit') setView('cockpit');
    const wp = guideAny(prefix);
    if (!wp) return;
    const q = new THREE.Quaternion(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const eye = ac.eye.clone().applyQuaternion(q).add(new THREE.Vector3(...fm.pos));
    const d = wp.sub(eye).applyQuaternion(q.invert()).normalize();
    lookTarget = { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y, -1, 1)), fov: 40 };
    sound.click();
  };

  if (isB737) {
    lesson = new Lesson737({ fm, sys, ac, el: $('lessonwin'), locate: (p) => checklist.onLocate(p), sound });
    lesson.onRestart = () => startFlight(false);
  }

  // ---------- Menus & windows ----------
  makeDraggable();
  const loadedQuality = settings.quality;
  const menus = new Menus({
    world, settings, starts, prefs, startsFor, aircraft,
    gfxInfo: `Şu an: ${GFX.preset === 'auto' ? `Otomatik → ${GFX.auto === 'igpu' ? 'Orta (dahili grafik)' : 'Yüksek'}` : GFX.preset} · ${GFX.gpu.name.replace(/^ANGLE \(|\)$/g, '').split(',').slice(0, 2).join(',')}`,
    onRenderScale: () => {
      const P2 = resolveGfx(settings, GFX.gpu);
      Object.assign(GFX, { scaleMin: P2.scaleMin, scaleMax: P2.scaleMax, dynRes: P2.dynRes });
      dynRes.apply(GFX.scaleMax);
    },
    acError: jetError ? `Learjet 35A yüklenemedi (${jetError.message || jetError}) — Cessna 172SP ile devam ediliyor.` : '',
    onFly: () => {
      // another aircraft (or graphics quality) needs a fresh page: save, reload, and fly as soon as it is loaded
      if (menus.acSel !== aircraft || settings.quality !== loadedQuality || (LIVERY_AC.includes(aircraft) && menus.acSel === aircraft && liveryFor() !== liveryAtLoad)) {
        settings.aircraft = menus.acSel;
        saveSettings();
        paused = true;
        $('loaderr').textContent = '';
        loadingArt(menus.acSel);
        $('load-tag').textContent = `${AIRCRAFT[menus.acSel].name} · ${worldName()}`;
        $('loading').classList.remove('hidden');
        progress(0, `${AIRCRAFT[menus.acSel].name} yükleniyor…`);
        reloadAndFly();
        return;
      }
      sound.start();
      applyEnvironment();
      startFlight();
      flightActive = true;
      paused = false;
      saveSettings();
    },
    onCancel: () => menus.showHome(flightActive),
    liveryFor: (model) => liveryFor(settings.startKey, model),
    onEnv: applyEnvironment,
    onSave: saveSettings,
    onPrefs: () => {
      renderer.toneMappingExposure = prefs.exposure;
      fov = prefs.fov;
      sound.volume = prefs.volume;
      sound.setMuted(sound.muted);
      if (traffic) { traffic.density = prefs.traffic ?? 1; if (!traffic.density) traffic.started = false; }
      saveSettings();
    },
  });
  menus.onHome = (cmd) => {
    sound.start();
    if (cmd === 'resume') { menus.hideHome(); paused = false; }
    else if (cmd === 'newflight') { setMpMode(''); mpSync(); menus.showFlightConfig(); }
    else if (cmd === 'mp') openLobby((room) => {
      setMpMode(room);
      if (room === 'mil') { location.href = `f22.html?world=${WORLD}`; return; }
      mpSync(); menus.showFlightConfig();
    });
    else if (cmd === 'checklist') { menus.hideHome(); if (flightActive) paused = false; showWin('checkwin', true); }
    else if (cmd === 'settings') showWin('setwin', true);
    else if (cmd === 'help') showWin('helpwin', true);
    else if (cmd === 'f22') setMpMode(''), location.href = `f22.html?world=${WORLD}`;
  };
  function openHome() {
    paused = true;
    menus.showHome(flightActive, flightActive ? `IAS ${Math.round(sys.readouts(env).ias)} kt · ${Math.round(fm.pos[1] * FT)} ft` : '');
  }
  function showWin(id, on) {
    $(id).classList.toggle('hidden', on === undefined ? undefined : !on);
    if (id === 'mapwin') mapView.visible = !$(id).classList.contains('hidden');
  }
  for (const x of document.querySelectorAll('[data-close]')) x.onclick = () => showWin(x.dataset.close, false);
  addEventListener('mousemove', (e) => $('topbar').classList.toggle('show', (e.clientY < 70 || $('topbar').matches(':hover')) && !mouseYoke && !menus.blocking));
  $('topbar').addEventListener('click', (e) => {
    const cmd = e.target.closest('button')?.dataset.cmd;
    if (!cmd) return;
    sound.start();
    ({
      home: openHome, newflight: () => { paused = true; menus.showFlightConfig(); }, checklist: () => showWin('checkwin'),
      goto: () => goTo.toggle(), map: () => showWin('mapwin'), services: () => showWin('svcwin'), autopilot: () => toggleAp(), view: () => setView(nextView()), settings: () => showWin('setwin'), help: () => showWin('helpwin'), pause: togglePause,
    })[cmd]();
  });

  // ---------- Messages ----------
  function message(html, seconds = 3, cls = '') {
    const el = $('msg');
    el.innerHTML = html;
    el.className = cls;
    msgTimer = seconds;
  }
  const goTo = new GoTo({ world, win: $('gotowin'), banner: $('gobar'), map: mapView, pos: () => [fm.pos[0], fm.pos[2]], message });
  function hideMessage() {
    $('msg').className = 'hidden';
    msgTimer = 0;
  }

  // ---------- Autopilot window + approach assistant ----------
  const assist = new ApproachAssist({ fm, sys, world, env, message });
  const apWin = new AutopilotWindow({ sys, fm, world, env, assist, sound });
  const toggleAp = () => {
    const w = $('apwin');
    if (w.classList.contains('hidden')) apWin.preselect();
    showWin('apwin');
  };

  // ---------- Ground services (Shift+G): fuel, catering, stairs, baggage, pushback ----------
  let services = null;
  try {
    const { GroundServices } = await import('./world/earth/services.js');
    services = new GroundServices({ scene, fm, sys, world, kind: aircraft, message: (...a) => message(...a) });
    if (pushback) { pushback.spot = () => services.tugSpot(); pushback.road = () => services.tugRoad(); }
  } catch (e) { console.warn('ground services', e); }
  const callTug = () => {
    if (services?.busy && !pushback.active) { services.dismissAll(); return message('Önce yer araçları ayrılıyor, sonra pushback çağır', 3); }
    pushback.toggle();
  };
  const PB = { idle: ['Bekliyor', 'Çağır'], approach: ['Geliyor', 'İptal'], connected: ['Bağlı: park frenini bırak (V)', 'Durdur'], push: ['İtiyor: Q / E ile yönlendir', 'Durdur'], stop: ['Duruyor: park frenini çek (V)', ''], leave: ['Ayrılıyor', ''] };
  let svcT = 0, svcHtml = '';
  function drawServices(dt) {
    if ($('svcwin').classList.contains('hidden') || (svcT -= dt) > 0 || !services) return;
    svcT = 0.25;
    const row = (id, name, info, act) => `<div class="svc"><div><b>${name}</b><span>${info}</span></div><button class="btn" data-svc="${id}"${act ? '' : ' disabled'}>${act || 'Çağır'}</button></div>`;
    const f = services.fuelInfo(), goal = services.fuelGoal ?? f.cap;
    let h = '';
    for (const s of services.list()) {
      h += row(s.id, s.name, s.id === 'fuel' && s.state === 'idle' ? `Depoda ${f.txt(f.now)}` : s.info, s.can === 'call' ? 'Çağır' : s.can === 'dismiss' ? 'Gönder' : '');
      if (s.id === 'fuel') h += `<div class="svc-fuel">Hedef<div class="seg small">${[0.25, 0.5, 0.75, 1].map((k) => `<button data-fuel="${k}" class="${Math.abs(goal / f.cap - k) < 0.01 ? 'on' : ''}">%${k * 100}</button>`).join('')}</div></div>`;
    }
    if (pushback) h += row('push', 'Pushback', ...(PB[pushback.state] || PB.idle));
    if (h !== svcHtml) $('svcbody').innerHTML = svcHtml = h;
  }
  $('svcbody').addEventListener('pointerdown', (e) => { // (pointerdown: the rows are redrawn while the status changes)
    const b = e.target.closest('button');
    if (!b || b.disabled || !services) return;
    sound.click(); svcT = 0;
    if (b.dataset.fuel) services.setGoal(+b.dataset.fuel);
    else if (b.dataset.svc === 'push') callTug();
    else if (b.dataset.svc === 'jetway') services.jet.state === 'idle' ? services.jet.call() : services.jet.dismiss();
    else { const s = services.sv[b.dataset.svc]; if (s.state === 'idle') services.call(b.dataset.svc); else services.dismiss(b.dataset.svc); }
  });

  // ---------- Views ----------
  const VIEWS = ['cockpit', 'chase', 'orbit', 'tower', 'flyby'];
  const VIEW_NAMES = { cockpit: 'Kokpit', chase: 'Takip', orbit: 'Dış görünüm', tower: 'Kule', flyby: 'Geçiş' };
  const nextView = () => VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
  function setView(v) {
    view = v;
    chasePos = flybyPos = null;
    $('viewname').textContent = VIEW_NAMES[v];
    message(VIEW_NAMES[v], 1);
  }
  function togglePause() {
    paused = !paused;
    if (paused) message('DURAKLATILDI <small>— P ile devam</small>', 1e9);
    else hideMessage();
  }

  // ---------- Input ----------
  const keys = new Set();
  let shift = false;
  const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  const typing = () => document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range';
  addEventListener('keydown', (e) => {
    shift = e.shiftKey;
    if (typing()) return;
    const k = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'PageUp', 'PageDown', 'Home', 'End'].includes(k)) e.preventDefault();
    if (!$('flightcfg').classList.contains('hidden')) {
      if (k === 'Escape') { menus.hideFlightConfig(); menus.showHome(flightActive); }
      return;
    }
    if (!$('home').classList.contains('hidden')) {
      if (k === 'Escape' && flightActive) { menus.hideHome(); paused = false; }
      return;
    }
    if (e.repeat) { keys.add(k); return; }
    keys.add(k);
    sound.start();
    if (k === 'Escape') openHome();
    else if (k === 'KeyP' && e.shiftKey && pushback) { callTug(); sound.click(); }
    else if (k === 'KeyG' && e.shiftKey) showWin('svcwin');
    else if (k === 'KeyP') togglePause();
    else if (k === 'Backspace') startFlight(true);
    else if (k === 'KeyC') setView(nextView());
    else if (/^Digit[1-5]$/.test(k)) setView(VIEWS[+k[5] - 1]);
    else if (k === 'Space') {
      mouseYoke = !mouseYoke;
      $('yoke').classList.toggle('hidden', !mouseYoke);
      $('yokedot').classList.toggle('hidden', !mouseYoke);
      message(mouseYoke ? 'Fare yoke AÇIK' : 'Fare yoke KAPALI', 1);
    } else if (k === 'KeyI') { prefs.hud = !prefs.hud; saveSettings(); }
    else if (k === 'F6') { e.preventDefault(); goTo.toggle(); }
    else if (k === 'KeyM') showWin('mapwin');
    else if (k === 'KeyK') showWin('checkwin');
    else if (k === 'KeyO') toggleAp();
    else if (k === 'KeyH' || k === 'Slash') showWin('helpwin');
    else if (k === 'KeyV') { fm.controls.parkingBrake = !fm.controls.parkingBrake; message(fm.controls.parkingBrake ? 'Park freni ÇEKİLDİ' : 'Park freni bırakıldı', 1.2); sound.click(); }
    else if (k === 'KeyG' && isJet && !isSingle) toggleGear();
    else if (k === 'KeyJ' && isJet && ac.nextSeat) { const st = ac.nextSeat(); look = { yaw: st.yaw || 0, pitch: st.yaw ? -0.05 : LOOK_PITCH }; if (view !== 'cockpit') setView('cockpit'); message(st.name + ' <small>(J: sonraki koltuk)</small>', 2); }
    else if (k === 'KeyN' && isJet && !isSingle && !isTwin && !isTprop) toggleSpeedbrake();
    else if (k === 'KeyU' && ac.toggleCargoDoor) { message(ac.toggleCargoDoor(), 2); sound.click(); }
    else if (k === 'KeyR' && e.shiftKey && spec.reheat) { sys.state.engine.reheat = !sys.state.engine.reheat; message('Reheat (afterburner) ' + (sys.state.engine.reheat ? 'HAZIR — gaz kolları tam ileride yanar' : 'KAPALI'), 1.8); sound.click(); }
    else if (k === 'BracketRight') stepFlaps(1);
    else if (k === 'BracketLeft') stepFlaps(-1);
    else if (k === 'KeyL' && e.shiftKey) {
      const v = [0, 0.35, 0.7, 1][([0, 0.35, 0.7, 1].findIndex((x) => x >= (sys.state.lights.panel || 0) - 0.01) + 1) % 4];
      sys.set('lights.panel', v);
      message(`Panel ışıkları %${Math.round(v * 100)}`, 1);
    }
    else if (k === 'KeyL') { sys.toggle('lights.landing'); sound.click(); message('İniş farı ' + (sys.state.lights.landing ? 'AÇIK' : 'KAPALI'), 1); }
    else if (k === 'KeyA' && e.shiftKey) { if (assist.active) assist.stop('Yaklaşma asistanı kapatıldı'); else sys.press('ap.AP'); sound.click(); }
    else if (k === 'Home' && e.shiftKey) { look = { yaw: 0, pitch: LOOK_PITCH }; fov = prefs.fov; }
  });
  addEventListener('keyup', (e) => { keys.delete(e.code); shift = e.shiftKey; });
  addEventListener('blur', () => keys.clear());
  const down = (...c) => c.some((k) => keys.has(k));

  function stepFlaps(dir) {
    const notches = flapNotches; // C172 0/10/20/30°, Learjet 0/8/20/40°
    let i = notches.findIndex((n) => Math.abs(n - fm.controls.flaps) < 0.01);
    if (i < 0) i = 0;
    i = clamp(i + dir, 0, notches.length - 1);
    fm.controls.flaps = notches[i];
    message(spec.flapNames ? `${isConcorde ? 'Burun / vizör' : 'Flap'}: ${spec.flapNames[i]}` : `Flap ${Math.round(notches[i] * flapMaxDeg)}°`, 1.4);
  }
  // Jet: gear handle (G). The handle cannot be raised with weight on wheels (down-lock solenoid).
  function toggleGear() {
    const isDown = gearHandleDown();
    if (isDown && fm.onGround) { message('Yerdeyken iniş takımı toplanamaz', 1.5, 'bad'); return; }
    setGear(!isDown);
    message(`İniş takımı ${isDown ? 'YUKARI' : 'AŞAĞI'}`, 1.2);
    sound.click();
  }
  // Jet: speedbrake / spoilers (N): retracted ↔ fully extended
  function toggleSpeedbrake() {
    const c = fm.controls;
    c.speedbrake = (c.speedbrake || 0) > 0.05 ? 0 : 1;
    message(`Spoiler ${c.speedbrake ? 'AÇIK' : 'KAPALI'}`, 1.2);
    sound.click();
  }

  // Mouse: cockpit interaction / look / orbit
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let drag = null;
  const pointerEvent = (type, e) => {
    if (view !== 'cockpit' || mouseYoke || menus.blocking) return { consumed: false };
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return (mc ? mc.pointer(type, raycaster, e) : ac.pointer(type, raycaster, e)) || { consumed: false };
  };
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sound.start();
    const r = e.button === 0 ? pointerEvent('down', e) : { consumed: false };
    if (r.consumed) { sound.click(); drag = { button: e.button, x: e.clientX, y: e.clientY, cockpit: true }; return; }
    drag = { button: e.button, x: e.clientX, y: e.clientY };
  });
  addEventListener('mouseup', (e) => {
    if (drag?.cockpit) pointerEvent('up', e);
    drag = null;
  });
  canvas.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    const r = pointerEvent('move', e);
    canvas.style.cursor = r.cursor || (mouseYoke ? 'none' : 'default');
    const tip = $('tip');
    if (r.label) {
      tip.textContent = r.label;
      tip.style.left = e.clientX + 16 + 'px';
      tip.style.top = e.clientY + 14 + 'px';
      tip.classList.remove('hidden');
    } else tip.classList.add('hidden');
    if (!drag || drag.cockpit) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, ls = 0.0035 * prefs.lookSens;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (view === 'cockpit' && drag.button === 2) {
      lookTarget = null;
      look.yaw = clamp(look.yaw - dx * ls, -2.7, 2.7);
      look.pitch = clamp(look.pitch - dy * ls, -1.2, 1.2);
    } else if (view !== 'cockpit' && (drag.button === 2 || (drag.button === 0 && !mouseYoke))) {
      if (view !== 'orbit') setView('orbit');
      orbit.yaw -= dx * 0.006 * prefs.lookSens;
      orbit.pitch = clamp(orbit.pitch + dy * 0.006 * prefs.lookSens, -1.2, 1.45);
    }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = pointerEvent('wheel', e);
    if (r.consumed) return;
    if (view === 'cockpit') fov = clamp(fov + e.deltaY * 0.03, 20, 100);
    else orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.001), CAM.orbitMin, 600);
  }, { passive: false });

  // Keyboard + mouse yoke + gamepad → fm.controls
  const hands = new Hands(spec, ['g115', 'g120tp', 'cap10', 'ea300'].includes(aircraft));
  let rudderHold = null;
  const padPrev = {};
  function readControls(dt) {
    const c = fm.controls, pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null, ax = (i) => pad?.axes[i] || 0, std = pad?.mapping === 'standard';
    const key = (neg, pos) => (shift ? 0 : (down(...pos) ? 1 : 0) - (down(...neg) ? 1 : 0));
    let [pitch, roll, yaw] = hands.update(dt, [key(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), key(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']), key(['KeyQ', 'KeyZ'], ['KeyE', 'KeyX'])],
      std ? [ax(1), ax(0), ax(2)] : [0, 0, 0], fm.instruments(env).ias, Math.hypot(...fm.vel), fm.w[0], fm.onGround);
    if (mouseYoke) {
      const s = (Math.min(innerWidth, innerHeight) * 0.35) / prefs.yokeSens;
      roll += clamp((mouse.x - innerWidth / 2) / s, -1, 1);
      pitch += clamp((mouse.y - innerHeight / 2) / s, -1, 1);
      Object.assign($('yoke').style, { left: innerWidth / 2 + 'px', top: innerHeight / 2 + 'px', width: s * 2 + 'px', height: s * 2 + 'px' });
      Object.assign($('yokedot').style, { left: clamp(mouse.x, innerWidth / 2 - s, innerWidth / 2 + s) + 'px', top: clamp(mouse.y, innerHeight / 2 - s, innerHeight / 2 + s) + 'px' });
    }
    let thr = 0, mix = 0, trim = 0, brake = down('KeyB') ? 1 : 0;
    if (isSingle) {
      // piston single: Shift+R / Shift+F mixture; trim as in the jets
      const d = (down('KeyR', 'PageUp') ? 1 : 0) - (down('KeyF', 'PageDown') ? 1 : 0);
      if (shift && spec.propLever) { const pr = (down('PageUp') ? 1 : 0) - (down('PageDown') ? 1 : 0); if (pr) sys.adjust('engine.prop', pr * 0.3 * dt); mix += (down('KeyR') ? 1 : 0) - (down('KeyF') ? 1 : 0); } // Tutor: Shift+PgUp / PgDn propeller lever
      else if (shift) mix += d; else thr += d;
      if (down('KeyT', 'Home') && !shift) trim += 1;
      if (down('KeyY', 'End')) trim -= 1;
    } else if (isTwin) {
      // piston twin: Shift+R / Shift+F mixture, Shift+PgUp / Shift+PgDn propeller levers (both engines), trim as in the jets
      if (down('KeyR')) shift ? (mix += 1) : (thr += 1);
      if (down('KeyF')) shift ? (mix -= 1) : (thr -= 1);
      const pr = (down('PageUp') ? 1 : 0) - (down('PageDown') ? 1 : 0);
      if (pr) shift ? sys.adjust('engine.prop', pr * 0.3 * dt) : (thr += pr);
      if (down('KeyT', 'Home') && !shift) trim += 1;
      if (down('KeyY', 'End')) trim -= 1;
    } else if (isJet) {
      // jet: no mixture; trim T (nose up) / Y (nose down) because G is the gear; Shift+F held = reverse thrust
      if (down('KeyR', 'PageUp') && !shift) thr += 1;
      if (down('KeyF', 'PageDown') && !shift) thr -= 1;
      if (down('KeyT', 'Home') && !shift) trim += 1;
      if (down('KeyY', 'End')) trim -= 1;
      reverseThrust(dt, shift && down('KeyF'));
      if (isB350 && shift) { const pr = (down('PageUp') ? 1 : 0) - (down('PageDown') ? 1 : 0); if (pr) sys.adjust('engine.prop', pr * 0.3 * dt); } // propeller levers
    } else {
      if (down('KeyR', 'PageUp')) shift ? (mix += 1) : (thr += 1);
      if (down('KeyF', 'PageDown')) shift ? (mix -= 1) : (thr -= 1);
      if (down('KeyT', 'Home') && !shift) trim += 1;
      if ((down('End') || (down('KeyG') && !shift))) trim -= 1;
    }

    if (pad) {
      if (!std) { const dz = (v) => (Math.abs(v) < 0.04 ? 0 : v); roll += dz(ax(0)); pitch += dz(ax(1)); yaw += dz(ax(2)); } // joystick or yoke hardware: direct
      const b = (i) => (pad.buttons[i] ? pad.buttons[i].value || (pad.buttons[i].pressed ? 1 : 0) : 0);
      thr += b(7) - b(6);
      if (b(0)) brake = 1;
      trim += b(12) - b(13);
      const edge = (i, fn) => { const on = pad.buttons[i]?.pressed; if (on && !padPrev[i]) fn(); padPrev[i] = on; };
      edge(5, () => stepFlaps(1));
      edge(4, () => stepFlaps(-1));
      edge(3, () => setView(nextView()));
      edge(1, () => (fm.controls.parkingBrake = !fm.controls.parkingBrake));
      edge(9, openHome);
    }
    // Auto-rudder (ground only, like the MSFS/X-Plane assist): holds the heading and the line it started rolling on
    // whenever the pilot gives no rudder input; pressing Q/E takes over, releasing holds the new heading.
    const rudderIn = Math.abs(yaw) > 0.05 || down('KeyQ', 'KeyZ', 'KeyE', 'KeyX');
    const gsNow = Math.hypot(fm.vel[0], fm.vel[2]);
    if (prefs.autoRudder !== false && fm.onGround && !fm.crashed && !assist.active && !pushback?.active && !rudderIn && gsNow > 0.8) {
      const hdgNow = fm.instruments(env).heading;
      if (!rudderHold) rudderHold = { hdg: hdgNow, x: fm.pos[0], z: fm.pos[2] };
      const h = rudderHold.hdg * DEG, cs = Math.cos(h), sn = Math.sin(h);
      const xt = (fm.pos[0] - rudderHold.x) * cs + (fm.pos[2] - rudderHold.z) * sn; // metres right of the line
      const vx = fm.vel[0] * cs + fm.vel[2] * sn;
      const target = rudderHold.hdg - clamp(xt * 1.5 + vx * 4, -10, 10);
      const err = ((((target - hdgNow) + 180) % 360) + 360) % 360 - 180;
      yaw = clamp(err * 0.25 - (-fm.w[1] / DEG) * 0.35, -1, 1);
    } else if (rudderIn || !fm.onGround || gsNow <= 0.8) rudderHold = null;
    c.pitch = clamp(pitch, -1, 1);
    c.roll = clamp(roll, -1, 1);
    c.yaw = clamp(yaw, -1, 1);
    c.brake = brake;
    if (thr) {
      c.throttle = clamp(c.throttle + thr * 0.4 * dt, 0, 1);
      sys.set('engine.throttle', c.throttle);
    }
    if (mix) sys.adjust('engine.mixture', mix * 0.3 * dt);
    if (trim) c.trim = clamp(c.trim + trim * 0.15 * dt, -1, 1);
  }

  // Jet reverse thrust while Shift+F is held (on the ground only): thrust levers to idle, reverse levers up
  // (reversers deploy at idle), then reverse power builds up while held; releasing stows them at idle.
  // JetSystems: engine.reverse 0..1 = reverse lever (reverse power), deploy needs weight on wheels + throttle ≤ 0.1.
  let revLever = 0;
  function reverseThrust(dt, held) {
    const c = fm.controls;
    if (held && !revOn) {
      if (!fm.onGround) {
        if (!revWarned) { message('Ters itki yalnızca yerde', 1.2, 'bad'); revWarned = true; }
        return;
      }
      revOn = true;
      revLever = 0.05;
      c.throttle = 0;
      sys.set('engine.throttle', 0);
      message('TERS İTKİ', 1);
    } else if (!held) {
      revWarned = false;
      if (revOn) {
        revOn = false;
        revLever = 0;
        c.throttle = 0;
        sys.set('engine.throttle', 0);
        sys.set('engine.reverse', 0);
      }
    }
    if (revOn) {
      revLever = clamp(revLever + 0.6 * dt, 0, 1);
      if (c.throttle > 0) { c.throttle = 0; sys.set('engine.throttle', 0); }
      sys.set('engine.reverse', revLever);
    }
  }

  // ---------- Wind & turbulence ----------
  const air = new Turbulence(spec.ref?.span || 11, (spec.ref?.span || 11) * 0.8), head = new Head(), chase = new Chase(); let windT = 0;
  env.rough = (x, z, gr) => roughness(x, z, gr.surface, gr.paved ?? !gr.grass);
  function updateWind(t) {
    const g = world.groundAt(fm.pos[0], fm.pos[2]);
    const agl = fm.pos[1] - g.height;
    const k = 0.5 + 0.5 * clamp(agl / 400, 0, 1);
    let spd = (settings.windKt / KT) * k;
    const dir = settings.windDir * DEG;
    spd *= 1 + ((0.15 * settings.turbulence) / 10) * Math.sin(t * 0.27);
    const mean = [-Math.sin(dir) * spd, 0, Math.cos(dir) * spd], G = air.update(clamp(t - windT, 0, 0.1), fm, gustSigma(settings.turbulence, agl, spd), mean, agl);
    windT = t; env.wind = [mean[0] + G[0], G[1], mean[2] + G[2]]; env.gust = air.gust;
  }

  // ---------- Camera ----------
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const acPos = new THREE.Vector3();
  let contact = null; // soft AO blob under the aircraft on the ground
  function lookAt(from, to) {
    camera.position.set(from[0], from[1], from[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(to[0], to[1], to[2]);
  }
  function groundClamp(p, h = 1) {
    p[1] = Math.max(p[1], world.groundAt(p[0], p[2]).height + h);
    return p;
  }
  function updateCamera(dt) {
    const p = fm.pos, f = fm.forward;
    acPos.set(p[0], p[1], p[2]);
    const flat = Math.hypot(f[0], f[2]) > 0.01 ? [f[0] / Math.hypot(f[0], f[2]), 0, f[2] / Math.hypot(f[0], f[2])] : [0, 0, -1];
    const menu = menus.blocking;
    const v = menu ? 'menu' : view;
    ac.setInterior(v === 'cockpit');
    if (isSingle || isTwin || isTprop) for (const q of composer.passes || []) if (q.aoMat) q.aoMat.uniforms.uR.value = v === 'cockpit' ? 0.35 : 1.3; // small airframe: the 2.6 m ambient occlusion radius blackens the cabin
    camera.near = v === 'cockpit' ? 0.03 : 0.3;
    let targetFov = 60;
    if (v === 'menu') {
      // slow cinematic orbit behind the menus
      orbit.yaw += dt * 0.06;
      const d = CAM.menu, from = [p[0] + Math.sin(orbit.yaw) * d, p[1] + CAM.menuUp, p[2] + Math.cos(orbit.yaw) * d];
      lookAt(groundClamp(from, 0.8), [p[0], p[1] + 0.2, p[2]]);
      targetFov = 50;
    } else if (v === 'cockpit') {
      _q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
      _v.copy(ac.eye).applyQuaternion(_q).add(acPos);
      const eng = !fm.engineRunning ? 0 : isJet && !isSingle && !isTwin ? 0.00015 + 0.00025 * (jetN1avg / 100) : 0.0004 + 0.0004 * (fm.rpm / 2700);
      camera.position.copy(_v);
      _e.set(look.pitch, look.yaw, 0, 'YXZ');
      _q2.setFromEuler(_e);
      camera.quaternion.copy(_q).multiply(_q2);
      head.apply(camera, _q, prefs.headMove ?? 1, eng);
      targetFov = fov;
    } else if (v === 'chase') {
      if (!chasePos) { chase.reset(); chasePos = true; }
      chase.update(paused ? 0 : dt, fm, CAM.chase, CAM.chaseUp, camera, groundClamp, prefs.headMove ?? 1);
    } else if (v === 'orbit') {
      const o = orbit;
      let c0 = [p[0], p[1] + 0.5, p[2]], yaw = o.yaw;
      if (o.tgt) { // dev: orbit a body-frame point, yaw relative to the nose (sim.setOrbit(yaw, pitch, dist, [x, y, z]))
        _q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
        _v.set(o.tgt[0], o.tgt[1], o.tgt[2]).applyQuaternion(_q);
        c0 = [p[0] + _v.x, p[1] + _v.y, p[2] + _v.z];
        yaw += Math.atan2(-f[0], -f[2]);
      }
      const from = [c0[0] + Math.sin(yaw) * Math.cos(o.pitch) * o.dist, c0[1] + Math.sin(o.pitch) * o.dist, c0[2] + Math.cos(yaw) * Math.cos(o.pitch) * o.dist];
      lookAt(groundClamp(from, 0.6), c0);
    } else if (v === 'tower') {
      const a = world.nearestAirport(p[0], p[2]).airport;
      const t = a.towerPos || [a.x + 150, a.elev + 20, a.z];
      lookAt(t, p);
      targetFov = clamp((2 * Math.atan(CAM.tower / Math.hypot(t[0] - p[0], t[1] - p[1], t[2] - p[2]))) / DEG, 1.5, 60);
    } else if (v === 'flyby') {
      if (!flybyPos || Math.hypot(flybyPos[0] - p[0], flybyPos[2] - p[2]) > 500) {
        const sp = Math.hypot(...fm.vel);
        const d = sp > 3 ? fm.vel.map((x) => x / sp) : f;
        const r = fm.right;
        flybyPos = groundClamp([p[0] + d[0] * 300 + r[0] * 30, p[1] + d[1] * 300 - 4, p[2] + d[2] * 300 + r[2] * 30], 2);
      }
      lookAt(flybyPos, p);
      targetFov = clamp((2 * Math.atan(CAM.flyby / Math.hypot(flybyPos[0] - p[0], flybyPos[1] - p[1], flybyPos[2] - p[2]))) / DEG, 4, 60);
    }
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
  }

  // ---------- HUD ----------
  // Jet warnings (HUD + aural): JetSystems' gearHorn / overspeed when available; otherwise gear not down & locked
  // with flaps beyond 25° or thrust near idle low and slow, overspeed above Vmo / Mmo.
  function jetWarnings(r) {
    if (r.gearHorn !== undefined && r.overspeed !== undefined) return { gearWarn: !!r.gearHorn && !fm.crashed, overspeed: !!r.overspeed && !fm.crashed };
    const gp = fm.gearPos ?? r.gear?.pos ?? 1;
    const green = Array.isArray(r.gear?.green) ? r.gear.green.every(Boolean) : gp > 0.98;
    const air = !fm.onGround && !fm.crashed;
    const gearWarn = air && !green && (fm.flap * flapMaxDeg > 25 || ((r.agl ?? 1e9) < 1000 && r.ias < 160 && fm.controls.throttle < 0.25)); // r.agl in ft
    const overspeed = !fm.crashed && (r.ias > (vSpd.vmo ?? 350) + 1 || (+r.mach || 0) > (vSpd.mmo ?? 0.81) + 0.005);
    return { gearWarn, overspeed };
  }
  let hudT = 0, hud = null;
  function updateHud(r, dt) {
    const c = fm.controls;
    const visible = !menus.blocking && (prefs.hud || view !== 'cockpit');
    $('hud').classList.toggle('hidden', !visible);
    if ((hudT += dt) < 0.1) return;
    hudT = 0;
    goTo.update(r, fm.pos[0], fm.pos[2], fm.onGround, !menus.blocking);
    if (visible) {
      hud ||= isSingle ? new FlightHud($('hud'), { jet: false }) : isTwin ? new TwinHud($('hud')) : new FlightHud($('hud'), { jet: isJet, engLabel: isTprop ? 'TORK' : 'N1' });
      const w = isJet ? jetWarnings(r) : {};
      const sb = isJet ? r.speedbrake ?? fm.speedbrakePos ?? c.speedbrake ?? 0 : 0;
      hud.update(r, { n1: Array.isArray(fm.n1) ? fm.n1 : null,
        c, near: r.gps && r.gps.dist != null ? { id: r.gps.id, dist: r.gps.dist, brg: r.gps.brg } : null,
        retract: isJet && !isSingle, gearPos: fm.gearPos ?? r.gear?.pos ?? 1, flapFrac: fm.flap || 0, flapDeg: ac.noseState ? ac.noseState().nose : (fm.flap || 0) * flapMaxDeg, sb,
        flapLabel: ac.noseState ? ac.noseLabel?.() ?? null : null,
        rev: isJet && !!(r.reverse || revOn), overspeed: !!w.overspeed, gearWarn: !!w.gearWarn, paused,
        mixture: isJet && !isSingle ? 1 : sys.state.engine.mixture, fuelCap: isTwin || isSingle ? r.fuelCapGal : isJet ? r.fuelTanks?.capacity || 6000 : 56,
      });
    }
    const near = world.nearestAirport(fm.pos[0], fm.pos[2]);
    $('topstatus').textContent = `${near.airport.id} ${(near.distance / NM).toFixed(1)} nm · ${fmtTime(settings.time)} · rüzgâr ${String(settings.windDir).padStart(3, '0')}/${settings.windKt}`;
  }

  // Scripted pilot for headless tests (?test=takeoff): full power, rotate at 55 kt, climb at ~75 kt.
  // dev: ?test=lesson — a scripted student flies the 737 landing course through the cockpit controls, logs every step
  function lessonRobot(dt) {
    const cp = ac.cockpit, L = lesson, c = fm.controls, r = sys.readouts(env);
    const ctl = (re) => cp.hits.map((h) => h.userData.ctl).find((k) => re.test(typeof k.label === 'function' ? k.label() : k.label));
    const st = (lessonRobot.s ??= { i: -1, t: 0, log: 0 });
    st.t += dt;
    if (L.result && !st.done) { st.done = 1; console.log('lesson RESULT ' + JSON.stringify(L.result) + ' td=' + JSON.stringify(L.td) + ' log=' + JSON.stringify(L.log)); }
    if (L.i !== st.i) { console.log(`lesson step ${L.i} ${L.step?.title ?? 'END'} t=${simTime.toFixed(0)} agl=${Math.round(L.agl())} ias=${Math.round(r.ias)} dist=${(L.dist() / NM).toFixed(1)}`); st.i = L.i; st.t = 0; st.did = 0; }
    if ((st.log += dt) > 10) { st.log = 0; console.log(`lesson t=${simTime.toFixed(0)} step=${L.i} agl=${Math.round(L.agl())} ias=${Math.round(r.ias)} vs=${Math.round(r.vsi)} ap=${sys.ap.lateral}/${sys.ap.vertical} on=${sys.ap.on} cdi=${(r.nav1?.cdi || 0).toFixed(2)} gs=${(r.nav1?.gs || 0).toFixed(2)} flap=${c.flaps.toFixed(3)} gear=${c.gear}`); }
    if (st.t < 2 || st.did) {
      if (L.i < 11 || fm.onGround) return;
    }
    const i = L.i;
    if (i === 0) L._next(true);
    else if (i === 1) ctl(/^APP/).click({ x: 0, y: 0 });
    else if (i === 2) { const k = ctl(/^AUTO BRAKE/); k.click({ x: 1, y: 0 }); k.click({ x: 1, y: 0 }); }
    else if (i === 3) ctl(/^IAS\/MACH/).wheel(-30, {});
    else if (i === 5) { setGear(true); c.flaps = spec.flapNotches[5]; }
    else if (i === 6) ctl(/^IAS\/MACH/).wheel(-20, {});
    else if (i === 7) ctl(/^Speedbrake/).click({ x: 0, y: 0 });
    else if (i === 8) { c.flaps = spec.flapNotches[7]; ctl(/^IAS\/MACH/).wheel(-(cp.mcp.spd - 145), {}); }
    if (i < 11) { st.did = 1; return; }
    // hand flying once the autopilot is off: hold the glide path, flare at 35 ft
    if (sys.ap.on) return;
    const agl = L.agl(), tgt = fm.onGround ? 0 : agl > 35 ? -720 + (r.nav1?.gs || 0) * 300 : -160;
    if (!fm.onGround) {
      c.pitch = clamp((tgt - r.vsi) / 900 + (r.pitch < -1 ? 0.1 : 0), -0.6, 0.6);
      c.roll = clamp(-(r.bank || 0) / 12 + clamp((r.nav1?.cdi || 0) * 0.15, -0.15, 0.15), -0.4, 0.4);
    } else { c.pitch = -0.2; c.roll = 0; }
  }

  function testPilot() {
    const c = fm.controls, r = sys.readouts(env);
    c.parkingBrake = false;
    c.throttle = 1;
    sys.set('engine.throttle', 1);
    c.pitch = r.ias < (vSpd.vr ?? 55) ? 0 : clamp((8 - r.truePitch) * 0.08 - fm.w[0] * 0.5, -0.5, 0.6);
    if (isJet && !isSingle && !fm.onGround && r.vsi > 300 && gearHandleDown()) setGear(false); // positive rate → gear up
    const hdgErr = ((startHeading - r.trueHeading + 540) % 360) - 180;
    c.yaw = fm.onGround ? clamp(hdgErr * 0.15, -1, 1) : 0;
    c.roll = clamp(-r.trueBank * 0.05 + (fm.onGround ? 0 : hdgErr * 0.02), -1, 1);
    if (!testPilot.logT || simTime - testPilot.logT > 5) {
      testPilot.logT = simTime;
      console.log(`t=${simTime.toFixed(0)} ias=${r.ias.toFixed(0)} alt=${r.altitude.toFixed(0)} vs=${r.vsi.toFixed(0)} rpm=${r.rpm.toFixed(0)} gnd=${fm.onGround} hdg=${r.trueHeading.toFixed(0)}`);
    }
  }

  // ---------- Damage, impacts, crash report ----------
  const PART_TR = {
    noseGear: 'Burun iniş takımı', leftGear: 'Sol ana iniş takımı', rightGear: 'Sağ ana iniş takımı', prop: 'Pervane', engine: 'Motor',
    leftWingOuter: 'Sol kanat ucu', leftWingInner: 'Sol kanat kökü', rightWingOuter: 'Sağ kanat ucu', rightWingInner: 'Sağ kanat kökü',
    hstab: 'Yatay stabilize (elevatör)', vstab: 'Dikey stabilize (rudder)',
  };
  if (fm.spec?.taildragger) PART_TR.noseGear = 'Kuyruk tekerleği';
  const STATE_TR = { ok: 'sağlam', damaged: 'hasarlı', collapsed: 'çöktü', detached: 'koptu', bent: 'büküldü', seized: 'kilitlendi', fire: 'YANIYOR' };
  const EVENT_MSG = {
    gearCollapse: (e) => `${PART_TR[e.part] || 'İniş takımı'} çöktü!`,
    propStrike: () => 'Pervane yere vurdu!',
    partDetached: (e) => `${PART_TR[e.part] || 'Parça'} koptu!`,
  };
  let shake = 0, crashAt = 0, crashReported = false, maxG = 0, impactMax = 0;
  function damageList() {
    const d = fm.damage;
    if (!d) return '';
    let html = '';
    for (const [k, name] of Object.entries(PART_TR)) {
      if (isJet && !isSingle && !isTwin && k === 'prop') continue; // no propeller on the jet
      const v = d[k] ?? 'ok';
      const cls = v === 'ok' ? 'ok' : v === 'damaged' || v === 'bent' ? 'dmg' : 'bad';
      html += `<span class="p">${name}</span><span class="st ${cls}">${STATE_TR[v] || v}</span>`;
    }
    const f = Math.round((d.fuselage ?? 1) * 100);
    html += `<span class="p">Gövde yapısı</span><span class="st ${f > 80 ? 'ok' : f > 35 ? 'dmg' : 'bad'}">%${f}</span>`;
    return html;
  }
  function showCrashReport() {
    crashReported = true;
    hideMessage();
    $('crash-title').textContent = fm.damage?.destroyed ? 'Kaza raporu — uçak kullanılamaz' : 'Kaza raporu';
    $('crash-reason').textContent = fm.crashed || 'Hasar';
    $('crash-list').innerHTML = damageList();
    $('crash-reason').insertAdjacentHTML('beforeend',
      `<div class="crash-stats">En sert darbe: ${Math.round(impactMax * 100)}% · en yüksek yük: ${maxG.toFixed(1)} g</div>`);
    $('crashwin').classList.remove('hidden');
  }
  $('crash-restart').onclick = () => { $('crashwin').classList.add('hidden'); startFlight(true); };
  $('crash-new').onclick = () => { $('crashwin').classList.add('hidden'); paused = true; menus.showFlightConfig(); };
  $('crash-look').onclick = () => { $('crashwin').classList.add('hidden'); setView('orbit'); };

  // Called once per frame after the aircraft visuals have seen the events.
  function processImpacts(dt) {
    const evs = fm.events || [];
    for (const e of evs) {
      const sev = Math.max(0, Math.min(1, e.severity ?? 0.5));
      if (e.type === 'impact' || e.type === 'gearCollapse' || e.type === 'propStrike' || e.type === 'partDetached') {
        sound.impact(sev);
        shake = Math.max(shake, 0.25 + sev);
        impactMax = Math.max(impactMax, sev);
        const m = EVENT_MSG[e.type];
        if (m && !fm.crashed) message(m(e), 2.5, 'bad big');
      } else if (e.type === 'bounce') {
        sound.impact(sev * 0.35);
        shake = Math.max(shake, sev * 0.4);
      } else if (e.type === 'splash') {
        sound.splash(sev);
        shake = Math.max(shake, sev * 0.8);
      } else if (e.type === 'touchdown') {
        shake = Math.max(shake, sev * 0.3);
        sound.wheel(-(e.vs || 0), Math.hypot(e.vel[0], e.vel[2]) * KT, isHeavy); // each wheel on its own
      }
    }
    if (fm.events) fm.events.length = 0;
    // continuous scrape / tire squeal from active ground contacts
    let metal = 0, tire = 0;
    for (const c of fm.contacts || []) {
      if (c.kind === 'metal') metal = Math.max(metal, Math.min(1, (c.slip || 0) / 15));
      else if (c.kind === 'tire' && (c.slip || 0) > 2) tire = Math.max(tire, Math.min(1, ((c.slip || 0) - 2) / 10));
    }
    sound.setScrape(paused ? 0 : metal, paused ? 0 : tire);
    if (metal > 0.05) shake = Math.max(shake, metal * 0.25);
    maxG = Math.max(maxG, Math.abs(fm.accelBody?.[1] ?? 0) / 9.81);
    // crash flow: short banner now, full report once the wreck has stopped
    if (fm.crashed && !crashAt) {
      crashAt = simTime;
      sound.burst(1.2, 260, 1.0);
      message(`<b>KAZA</b><br><small>${fm.crashed}</small>`, 4, 'bad big');
    }
    if (fm.crashed && !crashReported && (fm.atRest || simTime - crashAt > 12)) showCrashReport();
    shake = Math.max(0, shake - dt * 1.8);
  }
  function applyShake() {
    if (shake <= 0.001) return;
    const k = shake * shake * (view === 'cockpit' ? 0.04 * (prefs.headMove ?? 1) : 0.12);
    camera.position.x += (Math.random() - 0.5) * k;
    camera.position.y += (Math.random() - 0.5) * k;
    camera.position.z += (Math.random() - 0.5) * k;
    camera.rotateZ((Math.random() - 0.5) * k * 0.5);
    camera.rotateX((Math.random() - 0.5) * k * 0.3);
  }

  // ---------- Main loop ----------
  const timer = new THREE.Timer();
  let fpsFrames = 0, fpsTime = 0, shotFrame = 0;
  let perfOverlay = false;
  // dynamic resolution (Auto / presets): frame time → render scale, upscaled with the CAS sharpening of the grade pass
  const dynRes = new DynRes(renderer, composer, GFX, syncSharpen);
  syncSharpen();
  addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); perfOverlay = !perfOverlay; } });
  function frame(now) {
    timer.update(now); // the display's own frame time: smoother than the moment this code happens to run
    const dt = clamp(timer.getDelta(), 0.001, 0.1);
    if (msgTimer > 0 && msgTimer < 1e8 && (msgTimer -= dt) <= 0) hideMessage();

    // dev: ?warp=N runs N sim steps per rendered frame (headless test flights)
    for (let wi = 0, WARP = +(params.get('warp') || 1); wi < WARP && !paused; wi++) {
      if (wi > 0) { const rw = sys.readouts(env); ac.update(dt, rw); if (lesson?.active) lesson.update(dt, rw); }
      simTime += dt;
      readControls(dt);
      if (assist.active) {
        const pilot = down('KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE') && !shift;
        if (pilot || mouseYoke) assist.stop('Pilot devraldı — yaklaşma asistanı kapandı');
        else assist.update(dt, sys.readouts(env));
      }
      if (params.get('test') === 'takeoff') testPilot();
      if (params.get('test') === 'lesson' && lesson?.active) lessonRobot(dt);
      if (params.has('ctl')) { // dev: ?ctl=throttle,pitch,roll held every frame (cockpit lever / yoke animation checks)
        const [t, p, r] = params.get('ctl').split(',').map(Number);
        Object.assign(fm.controls, { throttle: t, pitch: p, roll: r });
        sys.set('engine.throttle', t);
      }
      if (params.get('test') === 'pushback' && pushback) { // dev: hook up, release the brake, push back with tail right
        if (!frame.pb && pushback.towbarless) { frame.pb = 1; fm.controls.parkingBrake = true; pushback.toggle(); }
        if (pushback.state === 'connected') fm.controls.parkingBrake = false;
        if (pushback.state === 'push' && simTime > 14) fm.controls.yaw = 1;
        if (!frame.pbl || simTime - frame.pbl > 2) { frame.pbl = simTime; console.log(`pb t=${simTime.toFixed(1)} ${pushback.state} spd=${pushback.speed.toFixed(2)} steer=${(pushback.steer / DEG).toFixed(0)} pos=${fm.pos.map((v) => v.toFixed(1))}`); }
      }
      if (params.get('test') === 'dive') { fm.controls.pitch = -0.6; fm.controls.throttle = 1; if (!frame.dl || simTime - frame.dl > 3) { frame.dl = simTime; console.log(`dive t=${simTime.toFixed(0)} alt=${Math.round(fm.pos[1] * 3.28)} crashed=${fm.crashed} rest=${fm.atRest} dmg=${JSON.stringify(fm.damage)}`); } }
      updateWind(simTime);
      sys.update(dt, env);
      pushback?.update(dt, fm.controls.yaw);
      services?.update(dt);
      // steps of 1/240 s or a little less that fill the frame exactly: a left-over part would make the ground run past in uneven jerks
      const n = Math.ceil(dt * 240 - 0.01), flown = airT;
      for (let i = 0; i < n; i++) fm.step(dt / n, env);
      airT = fm.onGround ? 0 : airT + dt;
      if (fm.touchdown && fm.touchdown !== lastTouchdown) {
        lastTouchdown = fm.touchdown;
        const fpm = Math.round(fm.touchdown.vs * 196.85);
        const rating = fpm > -80 ? 'Kaymak gibi!' : fpm > -200 ? 'Yumuşak iniş' : fpm > -400 ? 'Sert iniş' : 'Çok sert iniş';
        const g = world.groundAt(fm.pos[0], fm.pos[2]);
        if (flown > 1.2) message(`${rating}<br><small>${fpm} ft/dk${g.paved || g.water ? '' : ' · ' + g.surface}</small>`, 4, 'big'); // (not a skip over a bump in the take-off roll)
      }
      if (fm.scraping && !fm.crashed && msgTimer <= 0) message('Kuyruk sürtüyor!', 1, 'bad');
    }

    const r = sys.readouts(env);
    if (isJet) jetN1avg = ((+r.n1?.[0] || 0) + (+r.n1?.[1] || 0)) / 2;
    ac.update(dt, r);
    processImpacts(dt);
    if (!paused) head.update(dt, fm, ac.eye);
    updateCamera(dt);
    if (params.has('gsecam')) { // dev: look at the nearest airport's GSE garage (?gsecam=dist,height,side)
      const G = world.nearestAirport(fm.pos[0], fm.pos[2]).airport.gse;
      if (G) {
        const [dd, hh, sd] = (params.get('gsecam') || '35,12,10').split(',').map(Number);
        const e = G.elev ?? 0;
        camera.position.set(G.door[0] + G.out[0] * dd + G.along[0] * sd, e + hh, G.door[1] + G.out[1] * dd + G.along[1] * sd);
        camera.lookAt(G.door[0] + G.along[0] * 8, e + 3, G.door[1] + G.along[1] * 8);
      }
    }
    if (window.__camHook) window.__camHook(camera, ac); // dev / screenshot tooling: free camera override
    applyShake();
    mc?.update(dt, r, view === 'cockpit' && !menus.blocking);
    // In the cockpit the sun's shadow box shrinks around the aircraft → crisp window/roof/wing shadows in the cabin
    if (world.sun && world.shadowExtent0 === undefined) {
      world.shadowExtent0 = world.shadowExtent;
      world.shadowBias0 = [world.sun.shadow.bias, world.sun.shadow.normalBias];
    }
    if (world.sun) {
      const inCockpit = view === 'cockpit' && !menus.blocking;
      const ext = inCockpit ? CAM.shadow : world.shadowExtent0;
      if (world.shadowExtent !== ext) {
        world.shadowExtent = ext;
        const sc = world.sun.shadow.camera;
        sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
        sc.updateProjectionMatrix();
        world.sun.shadow.bias = inCockpit ? -0.0002 : world.shadowBias0[0];
        world.sun.shadow.normalBias = inCockpit ? 0.004 : world.shadowBias0[1];
      }
    }
    // 737 / Learjet: the flight deck is 15 m / 5 m ahead of the CG → centre the tight cockpit shadow box on the eye
    world.update(dt, camera, CAM.shadowAtEye && view === 'cockpit' && !menus.blocking ? camera.position : acPos);
    if (mp) { if (flightActive) mp.start(); mp.update(dt); mp.draw(flightActive && !menus.blocking); }
    if (traffic && !paused) {
      const [x, y, z] = fm.pos, [vx, vy, vz] = fm.vel, T = traffic.tcas, was = T.state;
      traffic.update(dt, { x, y, z, vx, vy, vz, onGround: fm.onGround }, camera);
      if (sys.powered) callouts?.tcas(T);
      if (isJet && sys.powered && T.state && T.state !== was) {
        const w = `${T.range.toFixed(1)} NM · ${Math.abs(T.dh) < 100 ? 'aynı yükseklikte' : `${Math.round(Math.abs(T.dh) / 100) * 100} ft ${T.dh > 0 ? 'yukarıda' : 'aşağıda'}`}`;
        message(T.state === 'TA' ? `Yakında uçak var<small>${w}</small>` : `<b>${T.state === 'climb' ? 'TIRMAN' : 'ALÇAL'}</b><small>TCAS · ${w}</small>`, 4, T.state === 'TA' ? '' : 'bad');
      }
    }
    if (TIER !== 'low') {
      contact = contact || new ContactShadow(scene);
      contact.update(ac.root, world, fm.pos, fm.forward, world.sky ? world.sky.night : 0, fm.spec?.gear);
    }
    updateBloom(bloom, GFX, world.isNight);
    if (shafts) shafts.updateSun(camera, world);
    renderer.toneMappingExposure = prefs.exposure * (world.exposureK || 1); // eye adaptation (twilight / night / overcast)
    renderer.info.reset();
    if ($('flightcfg').classList.contains('hidden')) { // (the flight configuration covers the whole screen: nothing to draw)
      if (composer) composer.render(dt);
      else renderer.render(scene, camera);
    }

    try { updateHud(r, dt); } catch (e) { if (!frame.hudErr) console.error((frame.hudErr = e)); } // HUD bugs must never stop the sim
    r.fieldElevFt = world.nearestAirport(fm.pos[0], fm.pos[2]).airport.elev * FT + 4;
    const ckOpen = !$('checkwin').classList.contains('hidden');
    try { checklist.update(r, ckOpen, dt); } catch (e) { if (!frame.ckErr) console.error('checklist:', (frame.ckErr = e).stack); }
    // Checklist guide: pulse a frame around the cockpit control for the next item; turn the head when asked
    if (lesson?.active && !paused) try { lesson.update(dt, r); } catch (e) { if (!frame.lsErr) console.error('lesson:', (frame.lsErr = e).stack); }
    const lg = lesson?.guide();
    const gp = guideAny(view === 'cockpit' && !menus.blocking ? (lg || (ckOpen ? checklist.guide : null)) : null);
    if (lookTarget) {
      look.yaw += (lookTarget.yaw - look.yaw) * Math.min(1, dt * 6);
      look.pitch += (lookTarget.pitch - look.pitch) * Math.min(1, dt * 6);
      fov += (lookTarget.fov - fov) * Math.min(1, dt * 6);
      if (Math.abs(lookTarget.yaw - look.yaw) + Math.abs(lookTarget.pitch - look.pitch) + Math.abs(lookTarget.fov - fov) / 100 < 0.003) lookTarget = null;
    }
    void gp;
    if (mapView.visible) mapView.draw(fm, r, sys);
    drawServices(dt);
    apWin.update(dt, r, !$('apwin').classList.contains('hidden'));
    if (isSingle) sound.update({
      rpm: r.rpm, power: clamp((r.pctPower || 0) / 100, 0, 1), running: r.engineRunning, starter: r.starterEngaged, ias: r.ias, gs: r.gs, onGround: fm.onGround, stall: r.stallWarning && !fm.onGround && !spec.noStallHorn,
      flapsMoving: !spec.manualFlaps && Math.abs(fm.flap - lastFlap) > 1e-5, gyro: spec.noGyros ? 0 : clamp((r.suction || 0) / 5, 0, 1), inside: view === 'cockpit' && !menus.blocking, crashed: !!fm.crashed,
    });
    else if (isTwin) sound.update({
      rpmEach: r.rpmEach, powerEach: r.hpEach?.map((h) => h / (spec.pistonEngine?.hp || 325)), running: r.engineRunning, starter: r.starterEngaged, ias: r.ias, gs: r.gs, onGround: fm.onGround,
      stall: r.stallWarning && !fm.onGround, flapsMoving: Math.abs(fm.flap - lastFlap) > 1e-5, gyro: clamp((r.suction || 0) / 5, 0, 1),
      gearPos: fm.gearPos ?? 1, gearWarn: jetWarnings(r).gearWarn, inside: view === 'cockpit' && !menus.blocking, crashed: !!fm.crashed,
    });
    else if (isJet) {
      const w = jetWarnings(r), gp = fm.gearPos ?? r.gear?.pos ?? 1;
      sound.update({
        n1: r.n1, n2: r.n2, np: r.np, torque: r.torque, npEach: r.rpmEach, torqueEach: r.torqueEach, reverse: !!(r.reverse ?? sys.state.engine?.reverse), starter: r.starterEngaged, running: fm.engineRunning ?? true,
        ias: r.ias, gs: r.gs, onGround: fm.onGround, stall: (r.stickShaker ?? r.stallWarning) && !fm.onGround, flapsMoving: Math.abs(fm.flap - lastFlap) > 1e-5,
        gearPos: gp, gearWarn: w.gearWarn, overspeed: w.overspeed, inside: view === 'cockpit' && !menus.blocking, crashed: !!fm.crashed,
      });
      if (paused || menus.blocking || fm.crashed) callouts?.voice.stop();
      else callouts?.update(dt, {
        agl: r.agl, alt: fm.pos[1] * FT, vsi: fm.vel[1] * 196.85, ias: r.ias, bank: r.trueBank ?? r.bank, gearDown: gp > 0.98, flap: fm.flap, onGround: fm.onGround, throttle: fm.controls.throttle,
        stall: r.stickShaker ?? r.stallWarning, power: sys.powered ?? true, gs: r.nav1?.gsValid && r.nav1.isLoc && Math.abs(r.nav1.cdi) < 1 ? r.nav1.gs : null,
      });
    } else sound.update({
      rpm: fm.rpm, power: fm.enginePower ?? fm.power, running: fm.engineRunning ?? true, starter: r.starterEngaged, ias: r.ias, gs: r.gs,
      onGround: fm.onGround, stall: r.stallWarning && !fm.onGround, flapsMoving: Math.abs(fm.flap - lastFlap) > 1e-5,
      gyro: r.suction != null ? clamp(r.suction / 5, 0, 1) : 1, inside: view === 'cockpit' && !menus.blocking, crashed: !!fm.crashed,
    });
    { // airframe noise from the same signals that move the pilot's head
      const live = !paused && !menus.blocking, v = [0, 1, 2].map((i) => fm.vel[i] - env.wind[i]), R = fm.right, g = fm.onGround ? world.groundAt(fm.pos[0], fm.pos[2]) : null;
      sound.feel({ buffet: live ? head.buffet : 0, shake: live ? head.shake : 0, beta: Math.asin(clamp((v[0] * R[0] + v[1] * R[1] + v[2] * R[2]) / Math.max(20, Math.hypot(...v)), -1, 1)), gs: live ? r.gs || 0 : 0, onGround: fm.onGround,
        paved: !g || (g.paved ?? !g.grass), inside: view === 'cockpit' && !menus.blocking, drag: 0.5 * (spec.gearTransit ? fm.gearPos || 0 : 0) + 0.2 * fm.flap + 0.3 * (fm.speedbrakePos || 0), crashed: !!fm.crashed });
    }
    lastFlap = fm.flap;

    // Headless testing: ?frames=N&post=1 stops after N frames and POSTs the canvas (tools/canvasshot.js)
    if (params.has('frames') && ++shotFrame >= +params.get('frames')) {
      renderer.setAnimationLoop(null);
      const r0 = sys.readouts(env);
      console.log(`shot: ck ${$("checkbody").innerHTML.length} t ${checklist._t?.toFixed?.(2)} dg ${(+r0.heading).toFixed(0)} compass ${(+(r0.compass ?? -1)).toFixed(0)} true ${(+r0.trueHeading).toFixed(0)} frames ${shotFrame} ias ${(+r0.ias).toFixed(0)} alt ${(+r0.altitude).toFixed(0)} rpm ${(+r0.rpm).toFixed(0)} pitch ${(+r0.pitch).toFixed(2)} bank ${(+r0.bank).toFixed(2)} running ${r0.engineRunning} crash ${fm.crashed} start ${settings.startKey}`);
      if (params.has('post')) canvas.toBlob((b) => fetch('/__shot', { method: 'POST', body: b }));
      return;
    }
    dynRes.update(timer.getDelta() || dt, paused || menus.blocking);
    fpsFrames++;
    if ((fpsTime += dt) > 0.5) {
      const fps = fpsFrames / fpsTime;
      const inf = renderer.info.render;
      $('fps').classList.toggle('hidden', !(settings.fpsShow || perfOverlay));
      $('fps').textContent = perfOverlay
        ? `${Math.round(fps)} fps · ${(1000 / Math.max(fps, 1)).toFixed(1)} ms · ${inf.calls} draw · ${(inf.triangles / 1e6).toFixed(2)} M tri · çözünürlük %${Math.round(GFX.scale * 100)} · ${GFX.preset}${GFX.auto ? ' (' + TIER + ')' : ''}`
        : `${Math.round(fps)} fps`;
      fpsFrames = fpsTime = 0;
    }
  }

  // ---------- Go ----------
  // "Uçuşa Başla" with another aircraft / quality → page reloaded → fly right away (sound starts on the first input)
  const flyNow = autoFly && !jetError;
  applyEnvironment();
  startFlight(auto || flyNow);
  $('viewname').textContent = VIEW_NAMES[view];
  // stable light count + every texture / program ready before the first frame (no freeze on the first view switch)
  progress(1, 'Grafikler hazırlanıyor…');
  if (!params.has('nopin')) new LightPin(scene);
  // a few world updates first: buildings, water, parked aircraft… are created there, and their programs should be linked
  // in parallel with the rest instead of one by one in the first frame
  if (!params.has('nowarm')) {
    camera.position.set(fm.pos[0], fm.pos[1] + 2, fm.pos[2]); camera.updateMatrixWorld();
    const at = new THREE.Vector3(...fm.pos), t0 = performance.now();
    for (let i = 0; i < 40 && performance.now() - t0 < 2500; i++) { world.update(0.016, camera, at); if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0)); }
    if (TIER !== 'low') contact = contact || new ContactShadow(scene);
    if (params.has('loadprof')) console.log(`LOADPROF world pre-update ${Math.round(performance.now() - t0)} ms`);
  }
  if (!params.has('nowarm')) console.log(`warm-up ${(await warmUp(renderer, scene, camera, composer)).toFixed(0)} ms`);
  const pg0 = renderer.info.programs.length, pt0 = performance.now(), pgSet = params.has('loadprof') && new Set(renderer.info.programs);
  if (!params.has('nowarm')) warmViews(camera, ac, () => (composer ? composer.render(0) : renderer.render(scene, camera)));
  if (pgSet) { console.log(`LOADPROF warmViews ${Math.round(performance.now() - pt0)} ms, programs ${pg0} -> ${renderer.info.programs.length}`); for (const p of renderer.info.programs) if (!pgSet.has(p)) console.log('LOADPROF late program ' + p.name + ' ' + p.type + ' ' + p.cacheKey.length); }
  if (pgSet) window.__pg = new Set(renderer.info.programs);
  $('loading').classList.add('hidden');
  if (mpMode() === 'mil') setMpMode(''); // (back from the military page)
  mpSync();
  if (auto || flyNow) { flightActive = true; paused = false; }
  else openHome();
  if (flyNow) saveSettings();
  if (jetError) saveSettings(); // the fallback to the Cessna is remembered (pick the Learjet again to retry)
  if (params.get('ui') === 'newflight') menus.showFlightConfig();
  if (params.get('test') === 'approach') setTimeout(() => {
    const s0 = currentStart();
    const e = apWin.ends.find((q) => q.a === s0.a) || apWin.ends[0];
    assist.start(e.a, e.ri, e.end, params.has('autoland'));
    setInterval(() => { const st = assist.status || {}; console.log(`appr ${assist.phase} along=${((st.along || 0) / 1852).toFixed(2)}nm xt=${Math.round(st.xt || 0)} agl=${Math.round((st.agl || 0) * 3.28)} ias=${Math.round(sys.readouts(env).ias)} crash=${fm.crashed}`); }, 3000);
  }, 200);
  // dev: ?probe=x,y (screen fractions) logs the meshes/materials under that screen point after a moment
  if (params.has('probe')) setTimeout(() => {
    for (const pt of params.get('probe').split(';')) {
      const [px, py] = pt.split(',').map(Number);
      raycaster.setFromCamera(new THREE.Vector2(px * 2 - 1, -(py * 2 - 1)), camera);
      const hits = raycaster.intersectObject(scene, true).filter((h) => h.object.visible && h.object.isMesh).slice(0, 3);
      console.log(`probe ${pt}: ` + hits.map((h) => `${h.object.name}[${[].concat(h.object.material).map((m) => m.name + ' c=' + (m.color ? m.color.getHexString() : '-')).join(',')}] d=${h.distance.toFixed(2)} local=${h.object.worldToLocal(h.point.clone()).toArray().map((v) => v.toFixed(2))} face=${h.face && h.face.normal ? 'n' : ''}`).join(' | '));
    }
  }, 1500);
  if (params.has('cktab')) { checklist.active = +params.get('cktab'); showWin('checkwin', true); }
  if (params.has('locate')) setTimeout(() => checklist.onLocate(params.get('locate')), 300);
  // dev: ?seat=N starts the cockpit view from the N-th seat (jet: 1 F/O, 2 cabin front, 3 cabin rear)
  if (params.has('seat') && ac.nextSeat) for (let i = 0; i < +params.get('seat'); i++) { const st = ac.nextSeat(); if (!params.has('lyaw')) look.yaw = st.yaw || 0; }
  // ?pickcheck: aim from the pilot's eye at each switch and log which control the mouse would actually hit
  if (params.has('pickcheck')) setTimeout(() => {
    const q = new THREE.Quaternion(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const eye = ac.eye.clone().applyQuaternion(q).add(new THREE.Vector3(...fm.pos));
    const names = isJet ? JET_GUIDES.map((g) => [g, ...(JET_GUIDE_ALIASES[g] || [])].join('|')) : ['Master ALT', 'Master BAT', 'Avionics BUS 1', 'FUEL PUMP', 'BEACON', 'LAND O', 'TAXI O', 'NAV O', 'STROBE', 'PITOT', 'Ignition', 'Throttle', 'Mixture', 'Flaps', 'Parking brake', 'Fuel selector', 'Altimeter setting', 'Heading indicator set', 'Heading bug', 'Panel lights', 'COM1', 'KAP AP', 'KAP HDG', 'KAP ALT', 'KAP ALT knob'];
    for (const name of names) {
      const wp = guideAny(name);
      if (!wp) { console.log('pick', name, '-> NOT FOUND'); continue; }
      raycaster.set(eye, wp.sub(eye).normalize());
      const r = (mc || ac).pointer('move', raycaster, {});
      console.log('pick', name, '->', r.label);
    }
  }, 500);
  if (params.get('ui') === 'settings') showWin('setwin', true);
  if (params.get('ui') === 'ap') toggleAp();
  renderer.setAnimationLoop(frame);
  if (params.has('loadprof')) requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => console.log(`LOADPROF playable ${Math.round(performance.now())}`))));
  window.sim = { get mp() { return mp; }, traffic, callouts, goTo, services, pushback, THREE, renderer, composer, dynRes, GFX, scene, camera, world, fm, sys, ac, mc, settings, starts, setView, startFlight, aircraft, assist,
    setLook: (yaw, pitch, f) => { look = { yaw, pitch }; if (f) fov = f; },
    setOrbit: (yaw, pitch, dist, tgt) => { orbit = { yaw, pitch, dist: dist ?? orbit.dist, tgt }; } }; // dev / screenshot tooling
}

main().catch((err) => {
  console.error(err);
  $('loaderr').textContent = 'Yükleme sırasında hata:\n' + (err.stack || err.message || err);
});
