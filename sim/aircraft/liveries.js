// Real airline liveries for the FlightGear-based airliner exteriors (A320, 777-9, 737-800): FlightGear community
// repaints (GPL-2.0, authors in assets/liveries/CREDITS.txt) packed by tools/gltf/pack_liveries.mjs into
// assets/liveries/<model>/<id>/<material>.jpg. A livery replaces the base-colour map of the glb materials named like
// the files (same UV layout: the repaints were made for these very models); no shader, no extra draws.
//
// API (also for the earth airport generator / any cheap copy of these glbs):
//   LIVERIES[model]                      -> [{ id, name, carrier, reg, tex: { materialName: url } }] (first = model default;
//                                           b77f: the default = Turkish Cargo carries textures too, for parked copies)
//   CARRIERS                             -> { thy: 'Turkish Airlines', ajet: 'AJet', pgt: 'Pegasus', sxs: 'SunExpress', cai: 'Corendon' }
//   liveryList(model)                    -> the list above ([] for models without real liveries)
//   liveryMaterials(model) / carriersOf(model) -> material names a livery swaps / carrier codes the model has
//   resolveLivery(model, idOrCarrier, rnd?) -> livery entry: exact id ('thy-bvb'), carrier code ('pgt': its first
//                                           livery), 'turkish' (a random Turkish carrier the model flies, rnd() in
//                                           [0,1)), anything else -> the default
//   getLiveryTexture(model, idOrCarrier, material, renderer?, { lo }) -> Promise<THREE.Texture|null> (cached, shared;
//                                           lo: 512 px copy for parked / distant aircraft)
//   turkishLiveryFor(model, icao)        -> livery id for a Turkish airport (hub carrier, else a stable pick)
//   loadLivery(model, idOrCarrier, renderer?) -> Promise<{ entry, textures: { materialName: Texture } }>
//   applyLivery(object3D | materials, model, idOrCarrier, renderer?, { clone }) -> Promise<entry>: swaps .map on every
//                                           material named like a livery material (original kept in userData.mapDefault;
//                                           clone: per-copy materials for shared glb clones)
import * as THREE from 'three';
import MORE from './liveryData.js';

const BASE = new URL('../../assets/liveries/', import.meta.url).href;
export const CARRIERS = { thy: 'Turkish Airlines', ajet: 'AJet', pgt: 'Pegasus', sxs: 'SunExpress', cai: 'Corendon' };
export const TURKISH = Object.keys(CARRIERS);

const L = (model, id, name, carrier, reg, mats) => ({ id, name, carrier, reg, tex: Object.fromEntries(mats.map((m) => [m, `${BASE}${model}/${id}/${m}.jpg`])) });
const B737 = ['737-800'], A320 = ['Fuse-Main', 'engine-CFM56'], B779 = ['AFR1', 'AFR3', 'AFR4', 'AFR5', 'AFR6', 'AFR8', 'AFR1rac'], B77F = ['AFR1', 'AFR3', 'AFR4', 'AFR5', 'AFR8'];

export const LIVERIES = {
  b737: [
    { id: 'default', name: 'Boeing (FlightGear varsayılan)', carrier: null, reg: null, tex: {} },
    L('b737', 'thy', 'Turkish Airlines (TC-JFO)', 'thy', 'TC-JFO', B737),
    L('b737', 'thy-bvb', 'Turkish Airlines "Borussia Dortmund" (TC-JHU)', 'thy', 'TC-JHU', B737),
    L('b737', 'ajet', 'AJet / AnadoluJet (TC-JFP)', 'ajet', 'TC-JFP', B737),
    L('b737', 'pgt', 'Pegasus (TC-AAE)', 'pgt', 'TC-AAE', B737),
    L('b737', 'sxs', 'SunExpress (TC-SNY)', 'sxs', 'TC-SNY', B737),
    L('b737', 'cai', 'Corendon Airlines (TC-TJM)', 'cai', 'TC-TJM', B737),
    L('b737', 'cai-detur', 'Corendon "Detur" (TC-TJJ)', 'cai', 'TC-TJJ', B737),
  ],
  a320: [
    { id: 'default', name: 'Swiss (HB-JLS)', carrier: null, reg: 'HB-JLS', tex: {} },
    L('a320', 'thy', 'Turkish Airlines (TC-JUF)', 'thy', 'TC-JUF', A320),
    L('a320', 'pgt', 'Pegasus (TC-DCE)', 'pgt', 'TC-DCE', A320),
  ],
  b779: [
    { id: 'default', name: 'Boeing 777X test (N779XW)', carrier: null, reg: 'N779XW', tex: {} },
    { ...L('b779', 'thy', 'Turkish Airlines (TC-LJL)', 'thy', 'TC-LJL', B779), parkedOnly: true }, // THY has no 777-9: only for the parked wide-bodies of the airports
  ],
  // 777F: Turkish Cargo is the glb's own skin (default; its textures are packed too, for the parked copies of the
  // earth airports); the others are foreign freighters (carrier null: never picked as a "Turkish" livery)
  b77f: [
    L('b77f', 'default', 'Turkish Cargo (TC-LJL)', 'thy', 'TC-LJL', B77F),
    L('b77f', 'fedex', 'FedEx Express', null, null, B77F),
    L('b77f', 'dhl', 'DHL / AeroLogic', null, null, B77F),
    L('b77f', 'uae', 'Emirates SkyCargo', null, null, B77F),
    L('b77f', 'boeing', 'Boeing "Worldliner" (N6066Z)', null, 'N6066Z', B77F),
  ],
};

LIVERIES.a380 = [{ id: 'default', name: 'Singapore Airlines (9V-SKA)', carrier: null, reg: '9V-SKA', tex: {} }];
LIVERIES.b744 = [{ id: 'default', name: 'KLM (PH-BFT)', carrier: null, reg: 'PH-BFT', tex: {} }];
LIVERIES.concorde = [{ id: 'default', name: 'British Airways (G-BOAA)', carrier: null, reg: null, tex: {} },
  L('concorde', 'afr', 'Air France', null, null, ['Fuselage']),
  L('concorde', 'sia', 'Singapore Airlines / British Airways (G-BOAD)', null, 'G-BOAD', ['Fuselage'])]; // 1977-80: Singapore colours on the left side only
// airlines from all over the world (tools/gltf/pack_liveries2.mjs); carrier null: never picked for a Turkish airport
LIVERIES.pa18 = [ // J3Cub PA-18 (GPL-3.0); paints by Brett Harrison (FlightGear Piper-PA-18, GPL-2.0+) carried over to its sheet (tools/gltf/pack_pa18.mjs)
  { id: 'default', name: 'Piper sarısı', carrier: null, reg: null, tex: {} },
  ...[['g-blln', 'Beyaz, mavi şerit (G-BLLN, Birleşik Krallık)', 'G-BLLN'], ['cs-aqn', 'Açık mavi, beyaz şerit (CS-AQN, Portekiz)', 'CS-AQN'], ['hb-oyb', 'Krem, kırmızı (HB-OYB, İsviçre)', 'HB-OYB'], ['d-elqy', 'Beyaz, üç renk şerit (D-ELQY, Almanya)', 'D-ELQY'], ['usarmy', 'U.S. Army L-21 sarısı (15445)', '15445']].map(([id, n, r]) => L('pa18', id, n, null, r, ['pa18paint']))];
LIVERIES.b350 = [
  { id: 'default', name: 'Beechcraft fabrika beyazı', carrier: null, reg: null, tex: {} },
  L('b350', 'airinuit', 'Air Inuit (C-GRJZ)', null, 'C-GRJZ', ['b350_paint']), L('b350', 'wheelsup', 'Wheels Up (N848UP)', null, 'N848UP', ['b350_paint']),
];
LIVERIES.g120tp = [ // own paint (tools/gltf/g120tp/paint.py); real paints only, no invented operators
  { id: 'default', name: 'Grob fabrika beyazı', carrier: null, reg: 'TC-GTP', tex: {} },
];
for (const [model, l] of Object.entries(MORE)) LIVERIES[model].push(...l.map(([id, name, mats]) => L(model, id, name, null, null, mats)));
for (const l of LIVERIES.b779) if (l.tex.AFR6) l.tex.AFR6 = `${BASE}b779/thy/AFR6.jpg`; // wing skin without the "777X" titles: one file for all of them

export const liveryList = (model) => LIVERIES[model] || [];
export const playerLiveries = (model) => liveryList(model).filter((l) => !l.parkedOnly); // what the menu offers
// glb material names a livery of this model replaces (b737: ['737-800'], a320: ['Fuse-Main', 'engine-CFM56'], b779: AFR*)
export const liveryMaterials = (model) => [...new Set(liveryList(model).flatMap((l) => Object.keys(l.tex)))];
export const carriersOf = (model) => [...new Set(liveryList(model).map((l) => l.carrier).filter(Boolean))];

export function resolveLivery(model, want = 'default', rnd = Math.random) {
  const list = liveryList(model);
  if (!list.length) return null;
  want = String(want || 'default').toLowerCase();
  if (want === 'thy-auto' || want === 'turkish') {
    const pool = list.filter((l) => l.carrier);
    return pool.length ? pool[Math.floor(rnd() * pool.length) % pool.length] : list[0];
  }
  return list.find((l) => l.id === want) || list.find((l) => l.carrier === want) || list[0];
}

const cache = new Map(); // url -> Promise<Texture>
export function loadTextureUrl(url, renderer) {
  if (!cache.has(url)) {
    cache.set(url, new THREE.TextureLoader().loadAsync(url).then((t) => {
      t.flipY = false; // glTF UV convention (the glb skins it replaces)
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 8);
      t.name = url.split('/').slice(-3).join('/');
      return t;
    }).catch((e) => { console.warn('livery texture', url, e); cache.delete(url); return null; }));
  }
  return cache.get(url);
}

// opts.lo: the 512 px copy (parked / distant aircraft)
export async function getLiveryTexture(model, want, material, renderer, opts = {}) {
  const e = resolveLivery(model, want);
  const url = e?.tex?.[material];
  return url ? loadTextureUrl(opts.lo ? url.replace(/\.jpg$/, '_lo.jpg') : url, renderer) : null;
}

export async function loadLivery(model, want, renderer) {
  const entry = resolveLivery(model, want);
  const textures = {};
  if (entry) await Promise.all(Object.entries(entry.tex).map(async ([m, url]) => { const t = await loadTextureUrl(url, renderer); if (t) textures[m] = t; }));
  return { entry, textures };
}

// materials: iterable of THREE materials, or an Object3D to traverse
// opts.clone: give the meshes of an Object3D their own copies of the livery materials first (glb clones share them)
export async function applyLivery(target, model, want, renderer, opts = {}) {
  const { entry, textures } = await loadLivery(model, want, renderer);
  const mats = new Set();
  const names = new Set(liveryMaterials(model));
  if (target?.isObject3D) target.traverse((o) => {
    if (!o.material) return;
    if (opts.clone) {
      const cl = (m) => {
        if (!names.has(String(m.name).replace(/_glass$/, ''))) return m;
        const ud = m.userData; m.userData = {}; // (userData may hold textures: not JSON-copyable)
        const c = m.clone();
        m.userData = ud; c.userData = { ...ud };
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(cl) : cl(o.material);
    }
    for (const m of [].concat(o.material)) mats.add(m);
  });
  else for (const m of target || []) mats.add(m);
  for (const m of mats) {
    const key = String(m.name || '').replace(/_glass$/, '');
    if (!('mapDefault' in m.userData)) m.userData.mapDefault = m.map || null;
    const t = textures[key] || null;
    const next = t || m.userData.mapDefault;
    if (next && m.map !== next) {
      if (t && m.userData.mapDefault) t.channel = m.userData.mapDefault.channel; // same UV set
      m.map = next;
      m.needsUpdate = true;
    }
  }
  return entry;
}

// "Otomatik" at a Turkish airport (ICAO LT**): the carrier based there (hub map), else a stable pick by ICAO among the
// Turkish carriers this model has; returns a livery id ('default' when the model has none)
const HUB = { LTFM: 'thy', LTBA: 'thy', LTFJ: 'pgt', LTAC: 'ajet', LTAI: 'sxs', LTBJ: 'sxs', LTFG: 'sxs', LTBS: 'cai', LTFE: 'cai', LTCG: 'ajet', LTAF: 'pgt', LTBU: 'ajet', LTCE: 'ajet' };
export function turkishLiveryFor(model, icao = '') {
  const list = liveryList(model).filter((l) => l.carrier);
  if (!list.length) return 'default';
  icao = String(icao || '').toUpperCase();
  const hub = list.find((l) => l.carrier === HUB[icao]);
  if (hub) return hub.id;
  let h = 7;
  for (const ch of icao) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const thy = list.filter((l) => l.carrier === 'thy');
  // THY dominates elsewhere: half of the other fields get it, the rest any Turkish carrier
  return (h & 1 && thy.length ? thy[0] : list[(h >>> 1) % list.length]).id;
}
