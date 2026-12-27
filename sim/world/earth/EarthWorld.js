// Earth world (?world=earth): real terrain / land cover / airports from installed 1°x1° scenery tiles
// (scenery/earth/, baked by tools/earth/bake.mjs; see docs/EARTH_WORLD.md). Same contract as World (sim/CONTRACT.md):
// sky, lights, clouds, rain, haze, env and per-frame update are inherited; terrain, water, airports, navaids,
// groundAt / terrainHeight and the map come from the tiles.
import * as THREE from 'three';
import { World } from '../World.js';
import { tileNoiseData } from '../noise.js';
import { U } from '../shaderlib.js';
import { restHidden } from '../gfx.js';
import { loadTerrainArrays, loadTexture, dataTexture } from '../textures.js';
import { Sky } from '../sky.js';
import { createSeaMaterial, SEA_DROP, Water } from '../water.js';
import { SEA, WaveField } from '../sea.js';
import { Clouds, preloadCloudNoise } from '../clouds.js';
import { AirportBuilder } from '../airports.js';
import { LightSet } from '../lights.js';
import { createBuildingMaterials } from '../facades.js';
import { inRect } from '../layout.js';
import { Rain } from '../rain.js';
import { GeoFrame, parseTile } from './geo.js';
import { TileSet, EarthTile } from './tiles.js';
import { earthTerrainSources, createEarthTerrainMaterial, EarthTerrainLOD } from './terrain.js';
import { buildEarthAirports, buildEarthNavaids, fieldOffset, osmPavedAt } from './airports.js';
import { EarthOsm } from './osm.js';
import { PhotoLayer } from './photo.js';
import { AerialLayer } from './aerial.js';
import { AirportGen, loadAirportDetails } from './aptgen.js';
import { Trees } from '../scenery.js';
import { setupImpostorTrees } from '../treeImpostor.js';
import { Landmarks } from './landmarks.js';
import { EarthOverview, CITIES } from './overview.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
export const EARTH_BASE = new URL('../../../scenery/earth/', import.meta.url).href;

export class EarthWorld extends World {
  constructor(opts) {
    super(opts);
    this.isEarth = true;
    this.lakes = [];
    this.towns = [];
    this.roads = null;
  }

  async init(progress = () => {}) {
    const T0 = performance.now(), cloudNoise = preloadCloudNoise();
    const P = (f, t) => { if (this.gfx.earthLog || /[?&]elog/.test(location.search)) console.log(`[earth] ${t} ${((performance.now() - T0) / 1000).toFixed(2)} s`); try { progress(f, t); } catch (e) { /* ignore */ } };
    const q = this.quality;
    P(0.02, 'Sahne dizini');
    const index = await TileSet.index(EARTH_BASE);
    // ?earthTiles=N36E030,N38E027: also load tiles not (yet) in index.json (testing while a bake is running)
    const extra = (new URLSearchParams(location.search).get('earthTiles') || '').toUpperCase().split(',').filter((n) => parseTile(n) && !index.tiles.includes(n));
    const names = index.tiles.concat(extra).filter((n) => parseTile(n));
    if (!names.length) throw new Error('no earth tiles installed');
    // origin = centre of the installed tiles (rebased per region; docs/EARTH_WORLD.md "Floating origin")
    const ll = names.map(parseTile);
    const la0 = Math.min(...ll.map((t) => t.lat)), la1 = Math.max(...ll.map((t) => t.lat)) + 1;
    const lo0 = Math.min(...ll.map((t) => t.lon)), lo1 = Math.max(...ll.map((t) => t.lon)) + 1;
    this.geo = new GeoFrame((la0 + la1) / 2, (lo0 + lo1) / 2);
    this.region = { la0, la1, lo0, lo1 };
    const [bx0, bz0] = this.geo.toXZ(la1, lo0), [bx1, bz1] = this.geo.toXZ(la0, lo1);
    this.bounds = { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 };
    this.tileSet = new TileSet(this.geo, EARTH_BASE);
    await this.tileSet.loadMeta(names);
    if (!this.tileSet.tiles.size) throw new Error('no earth tiles installed');
    // floating origin per session: put the origin at the probable start (all of Turkey spans ~1700 km; float32
    // world-space shading / vertices stay precise near the origin), bounds = the tiles that really exist
    {
      const ms = [...this.tileSet.tiles.values()].map((t) => t.meta);
      const [sx, sz] = this._startHint(), [slat, slon] = this.geo.toLatLon(sx, sz);
      const ll2 = ms.map((m) => ({ lat: m.lat, lon: m.lon }));
      const a0 = Math.min(...ll2.map((t) => t.lat)), a1 = Math.max(...ll2.map((t) => t.lat)) + 1;
      const o0 = Math.min(...ll2.map((t) => t.lon)), o1 = Math.max(...ll2.map((t) => t.lon)) + 1;
      this.geo = new GeoFrame(Math.round(slat * 4) / 4, Math.round(slon * 4) / 4);
      this.region = { la0: a0, la1: a1, lo0: o0, lo1: o1 };
      const [cx0, cz0] = this.geo.toXZ(a1, o0), [cx1, cz1] = this.geo.toXZ(a0, o1);
      this.bounds = { minX: cx0, maxX: cx1, minZ: cz0, maxZ: cz1 };
      this.tileSet = new TileSet(this.geo, EARTH_BASE);
      for (const m of ms) this.tileSet.tiles.set(m.name, new EarthTile(m, this.geo, `${EARTH_BASE}${m.name}/`));
    }
    const metas = [...this.tileSet.tiles.values()].map((t) => t.meta);
    // detailed OSM airport layouts (scenery/earth/airports, tools/earth/bake_airports.mjs)
    const aptDetails = await loadAirportDetails(EARTH_BASE, metas);
    // streaming by distance (docs/EARTH_WORLD.md §3): tiles within loadR of the start hint now, the rest in update()
    this.loadR = this.gfx.earthLoadR || 60000;
    this.unloadR = this.loadR + 45000;
    const hint = this._startHint();
    let tiles = [...this.tileSet.tiles.values()].filter((t) => this._tileDist(t, hint[0], hint[1]) < this.loadR);
    if (!tiles.length) tiles = [...this.tileSet.tiles.values()].slice(0, 1);
    let done = 0;
    const aniso = this.aniso = Math.min(this.gfx.maxAniso || 8, this.renderer.capabilities.getMaxAnisotropy());
    await Promise.all(tiles.map(async (t) => { await t.load(aniso); P(0.04 + 0.3 * (++done / tiles.length), `Arazi ${t.name}`); }));
    for (const t of tiles) this.tileSet.stitchTile(t);
    P(0.36, 'Havalimanları');
    this.airports = buildEarthAirports(metas, this.geo, aptDetails);
    this.aptGen = new AirportGen(this);
    this.tileSet.flatten(this.airports);
    this.lmk = await Landmarks.load(this, EARTH_BASE); // landmark models (stadium, mosques, towers…)
    this.aptm = await Landmarks.loadAirports(this, EARTH_BASE); // terminal + tower models of the airports
    for (const t of tiles) { this.lmk.flattenTile(t); this.aptm.flattenTile(t); }
    for (const t of tiles) { t.buildPyramid(5); t.buildNormalTex(); }

    const noiseData = tileNoiseData(256, 77);
    this.noiseTex = dataTexture(noiseData, 256, 256, { mip: true });
    U.uNoise.value = this.noiseTex;
    P(0.4, 'Dokular');
    const tsize = q === 'high' ? 1024 : q === 'medium' ? 512 : 256;
    const [terrainTex, asph, asphN, conc, concN] = await Promise.all([
      loadTerrainArrays(tsize, q !== 'low', (f) => P(0.4 + f * 0.15, 'Dokular')),
      loadTexture('asphalt_diff', tsize, true), loadTexture('asphalt_nor', tsize, false),
      loadTexture('concrete_diff', tsize, true), loadTexture('concrete_nor', tsize, false),
    ]);
    this.tex = { terrain: terrainTex, asph, asphN, conc, concN, noise: this.noiseTex };
    P(0.56, 'Gökyüzü');
    await tick();
    this.scene.add(this.root);
    this.sky = new Sky(this.renderer, q);
    this.root.add(this.sky.dome, this.sky.stars);
    this._initLights(q);

    P(0.6, 'Arazi');
    this.regionTex = this._regionHeightTex();
    const src = earthTerrainSources();
    this.aptUniform = { value: Array(8).fill(0).map(() => new THREE.Vector3(0, 0, -1e5)) };
    this.aptN = { value: 0 };
    this.photo = new PhotoLayer(this.renderer, q, this.gfx);
    for (const t of tiles) this.photo.addTile(t);
    this.aerial = (await AerialLayer.key()) ? new AerialLayer(this.renderer, this.geo, q, this.gfx) : null; // own key only
    const topts = { photo: this.photo, aerial: this.aerial, quality: q, src, treeFar: q === 'high' ? 4800 : q === 'medium' ? 3000 : 1100, aptUniform: this.aptUniform, aptN: this.aptN, agUniforms: this.aptGen.terrainUniforms() };
    this._mkTerrainMat = (t) => createEarthTerrainMaterial(terrainTex, topts, t);
    this.terrain = new EarthTerrainLOD(tiles, this.root, q, this.gfx, this._mkTerrainMat);
    this.terrainMat = this.terrain.mats.get(tiles[0]);
    this._updateApts(this.camera.position);

    P(0.68, 'Deniz');
    this.waves = new WaveField(this.renderer, q);
    this.waterMat = createSeaMaterial(q); // open sea; coasts, lakes and rivers: earth/terrain.js
    this.water = new Water(this.waterMat, [], -SEA_DROP);
    this.root.add(this.water.group);

    P(0.72, 'Havalimanları');
    await tick();
    this.lightSet = new LightSet();
    this.bmats = createBuildingMaterials(q);
    // AirportBuilder works on a level field at a.elev: hand it the terrain in that frame (minus the field plane), then
    // tilt each airport group onto its sloped plane and lift its lights by the same offset
    const near = (x, z) => this.airports.find((a) => (x - a.x) ** 2 + (z - a.z) ** 2 < (a._radius + 1200) ** 2);
    // (tiles not loaded yet: the airport sits on its flattened field plane anyway)
    const gen = { surface: (x, z) => { const a = near(x, z); if (!this.tileSet.tileAt(x, z)) return a ? a.elev : 0; return this.terrainHeight(x, z) - (a ? fieldOffset(a, x, z) : 0); } };
    this.airportBuilder = new AirportBuilder({ gen, quality: q, tex: this.tex, materials: this.bmats, lights: this.lightSet });
    this.root.add(this.airportBuilder.build(this.airports));
    this.airportBuilder.rwUniforms.uRwTone.value.set(0.45, 0.82, 1.5, 0); // grey asphalt, light concrete
    this._tiltAirports(near);
    { const h = this._startHint(); this.aptGen.buildNear({ x: h[0], y: 0, z: h[1] }); }
    this.navaids = buildEarthNavaids(metas, this.geo, this.airports, (x, z) => this.terrainHeight(x, z));
    // OpenStreetMap layers (roads, bridges, buildings, landmarks, street lights; sim/world/earth/osm.js) + 3D forests
    this.osm = new EarthOsm(this);
    for (const t of tiles) this.osm.addTile(t);
    this.trees = this.skip.has('trees') ? { group: new THREE.Group(), update() {} } : this._earthTrees(q);
    this.root.add(this.trees.group);
    this.root.add(this.lmk.group, this.aptm.group);
    this.landmarks = new THREE.Group();
    this.landmarks.userData.update = () => {};
    this.townGroup = null;
    this.lightPoints = this._buildLights();
    for (const p of this.lightPoints) this.root.add(p);

    P(0.95, 'Bulutlar');
    await cloudNoise;
    this.clouds = new Clouds(this.renderer, this.root, q, this.regionTex);
    this._earthClouds();
    if (this.gfx.cloudScale) this.clouds.scale = this.gfx.cloudScale;
    if (this.gfx.cloudSteps) this.clouds.uniforms.uSteps.value = this.clouds.steps = this.gfx.cloudSteps;
    this.rain = new Rain(q);
    this.root.add(this.rain.mesh);

    // moving map: overview of the whole country (tiles further away are not loaded) + city labels
    try { this.overview = await EarthOverview.load(EARTH_BASE); } catch (e) { console.warn('map overview:', e); }
    this.towns = CITIES.map(([name, lat, lon, big]) => { const [x, z] = this.geo.toXZ(lat, lon); return { name, x, z, kind: big ? 'city' : 'town', r: 0 }; });
    // map / menu land cover: 1024² over the region bounds (forest, urban, farm, dryness)
    this.lc = { data: this._regionCover(1024) };
    this.root.traverse((o) => o.layers.enable(5));
    this.scene.fog = new THREE.FogExp2(0x9fb4c8, 0.00004);
    this._applyEnv(true);
    this._ready = true;
    // air starts (main.js buildStarts): over the Bosphorus if Istanbul is installed, else over the region centre
    const bos = this.geo.toXZ(41.0, 28.99); // southern entrance of the Bosphorus, heading up the strait
    const hasBos = this.tileSet.tileAt(bos[0], bos[1]);
    this.airStarts = [hasBos
      ? { key: 'air:bosphorus', kind: 'cruise', a: null, title: 'Boğaz üzerinde 3.000 ft', sub: 'İstanbul Boğazı · kuzeye', aptSub: '3.000 ft, İstanbul Boğazı', pos: [bos[0], 0, bos[1]], heading: 20, altFt: 3000, kt: 150 }
      : { key: 'air:region', kind: 'cruise', a: null, title: '4.500 ft seyir', sub: 'bölge merkezi', aptSub: '4.500 ft', pos: [0, 0, 0], heading: 20, altFt: 4500, kt: 140 }];
    P(1, 'Hazır');
  }

  // where the flight will probably start (URL ?start=<ICAO> / cruise, else the first large airport = the menu default)
  _startHint() {
    const sp = (new URLSearchParams(location.search).get('start') || '').toUpperCase();
    const metas = [...this.tileSet.tiles.values()].map((t) => t.meta);
    const apts = metas.flatMap((m) => m.airports || []);
    const a = apts.find((q) => q.ident === sp) || (sp === 'CRUISE' || sp === 'AIR' ? null : (apts.find((q) => q.ident === 'LTFM') || apts.find((q) => q.type === 'large_airport')));
    return a ? this.geo.toXZ(a.lat, a.lon) : this.geo.toXZ(41.0, 28.99);
  }
  _tileDist(t, x, z) { const r = t.rect; return Math.hypot(Math.max(r.x0 - x, 0, x - r.x0 - r.w), Math.max(r.z0 - z, 0, z - r.z0 - r.h)); }

  // 3D forests: the island tree system on the tile tree fractions (+ OSM forests folded in by the baker)
  _earthTrees(q) {
    const self = this;
    const gen = { surface: (x, z) => self.terrainHeight(x, z), finalAt: (x, z) => self.terrainHeight(x, z), riverDist: (x, z) => { const t = self.tileSet.tileAt(x, z); return t && t.waterAt(x, z) > 0.4 ? 0 : 1e9; }, lakes: [] };
    const lc = {
      forTile: (x0, z0, T) => { // (looks only at the airports that reach into this square)
        const apt = self.aptGen.near(x0 - 10, z0 - 10, T + 20);
        return (x, z) => { const t = self.tileSet.tileAt(x, z), f = t ? t.treeAt(x, z) : 0; return f > 0 && t.waterAt(x, z) < 0.35 && !(apt.length && self.aptGen.inside(x, z, apt)) ? f : 0; };
      },
      urban: () => 0, enclosed: () => 0, fields: { laneDist: () => 1e9 },
    };
    const roads = { dist: (x, z) => self.osm.clearAt(x, z) };
    const tr = new Trees(gen, lc, roads, this.airports, [], q, this.noiseTex);
    setupImpostorTrees(tr, q);
    tr.farFrac = 1; if (q === 'high') tr.spacing = 7.5; // (2 triangles per tree)
    tr.unbounded = true;
    tr.lone = 0.0005; // single trees outside the mapped woods: about nine per km2 (the steppe is bare)
    tr.treeLine = 1750;
    return tr;
  }

  // streaming: a tile arrived / leaves
  _onTileLoaded(t) {
    this.tileSet.stitchTile(t);
    this.tileSet.flatten(this.airports, t);
    this.lmk.flattenTile(t); this.aptm.flattenTile(t);
    t.buildPyramid(5);
    t.buildNormalTex();
    this.photo.addTile(t);
    this.terrain.addTile(t, this._mkTerrainMat(t));
    this._regionTexTile(t);
    this.osm.addTile(t);
    this._map = null;
  }
  _unloadTile(t) {
    this.osm.removeTile(t);
    this.terrain.removeTile(t);
    this.photo.removeTile(t);
    t.unload();
    this._regionTexTile(t);
  }
  _stream(cp) {
    if (this._loadingTile) return;
    const all = [...this.tileSet.tiles.values()];
    for (const t of all) if (t.loaded && this._tileDist(t, cp.x, cp.z) > this.unloadR) this._unloadTile(t);
    const next = all.filter((t) => !t.loaded && !t._failed && this._tileDist(t, cp.x, cp.z) < this.loadR).sort((a, b) => this._tileDist(a, cp.x, cp.z) - this._tileDist(b, cp.x, cp.z))[0];
    if (!next) return;
    this._loadingTile = next;
    next.load(this.aniso).then(() => { if (this._tileDist(next, cp.x, cp.z) < this.unloadR) this._onTileLoaded(next); else next.unload(); })
      .catch((e) => { console.warn('tile load failed', next.name, e); next._failed = true; })
      .finally(() => { this._loadingTile = null; });
  }
  _regionTexTile(t, noUpload) {
    if (!this.regionTex || !this.regWin) return;
    const { la1, lo0, lo1, la0 } = this.regWin, PX = 512, W = this.regionTex.image.width, d = this.regionTex.image.data;
    if (t.lon < lo0 || t.lon >= lo1 || t.lat < la0 || t.lat >= la1) return;
    const ox = (t.lon - lo0) * PX, oy = (la1 - (t.lat + 1)) * PX, deep = THREE.DataUtils.toHalfFloat(-60);
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
      let v = deep;
      if (t.loaded) { const st = (t.GN - 1) / PX, i = Math.min(t.GN - 1, Math.round((y + 0.5) * st)), j = Math.min(t.GN - 1, Math.round((x + 0.5) * st)); v = THREE.DataUtils.toHalfFloat(t.h[i * t.GN + j]); }
      d[(oy + y) * W + ox + x] = v;
    }
    if (!noUpload) this.regionTex.needsUpdate = true;
  }
  // the region height texture is a window of NW x NH tiles that follows the aircraft (all of Turkey at 512 px per
  // tile would be 10240 x 4096); moved when the camera gets within 2 tiles of its edge
  _regionWindow(x, z, force) {
    const tex = this.regionTex; if (!tex) return;
    const NW = tex.image.width / 512, NH = tex.image.height / 512, r = this.region, w = this.regWin;
    const [lat, lon] = this.geo.toLatLon(x, z);
    if (!force && w && (lon >= w.lo0 + 2 || w.lo0 === r.lo0) && (lon <= w.lo1 - 2 || w.lo1 === r.lo1) && (lat >= w.la0 + 2 || w.la0 === r.la0) && (lat <= w.la1 - 2 || w.la1 === r.la1)) return;
    const lo0 = Math.max(r.lo0, Math.min(r.lo1 - NW, Math.round(lon - NW / 2))), la0 = Math.max(r.la0, Math.min(r.la1 - NH, Math.round(lat - NH / 2)));
    if (!force && w && w.lo0 === lo0 && w.la0 === la0) return;
    this.regWin = { la0, la1: la0 + NH, lo0, lo1: lo0 + NW };
    tex.image.data.fill(THREE.DataUtils.toHalfFloat(-60));
    for (const t of this.tileSet.tiles.values()) if (t.loaded) this._regionTexTile(t, true);
    const [x0, z0] = this.geo.toXZ(la0 + NH, lo0), [x1, z1] = this.geo.toXZ(la0, lo0 + NW);
    this.regUniform.value.set(x0, z0, x1 - x0, z1 - z0);
    tex.needsUpdate = true;
  }

  _tiltAirports(near) {
    const grp = this.airportBuilder.group;
    for (const a of this.airports) {
      if (!a._gx && !a._gz) continue;
      const ag = grp.children.find((c) => c.name === a.id);
      if (!ag) continue;
      const pivot = new THREE.Group();
      pivot.name = a.id + '-plane';
      pivot.position.set(a.x, a.elev, a.z);
      pivot.rotation.set(-Math.atan(a._gz), 0, Math.atan(a._gx), 'XZY');
      grp.remove(ag); pivot.add(ag); grp.add(pivot);
      ag.position.set(0, -a.elev, 0);
    }
    const ls = this.lightSet;
    for (let i = 0; i < ls.count; i++) {
      const x = ls.pos[i * 3], z = ls.pos[i * 3 + 2], a = near(x, z);
      if (a) ls.pos[i * 3 + 1] += fieldOffset(a, x, z);
    }
  }

  _initLights(q) {
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = !this.skip.has('shadows');
    const sm = this.gfx.shadowMap || (q === 'high' ? 4096 : q === 'medium' ? 2048 : 1024);
    this.sun.shadow.mapSize.set(sm, sm);
    this.shadowExtent = q === 'high' ? 160 : q === 'medium' ? 120 : 80;
    const sc = this.sun.shadow.camera;
    sc.left = -this.shadowExtent; sc.right = this.shadowExtent; sc.top = this.shadowExtent; sc.bottom = -this.shadowExtent;
    sc.near = 10; sc.far = 8000;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = q === 'high' ? 0.04 : 0.08;
    this.sun.shadow.radius = 2;
    this.root.add(this.sun, this.sun.target);
    this._initCascades(q);
    this.hemi = new THREE.HemisphereLight(0x223355, 0x080808, 0);
    this.root.add(this.hemi);
  }

  // half-float height over the region bounds (cloud ray stop): 512 px per tile
  _regionHeightTex() {
    const { la0, la1, lo0, lo1 } = this.region, PX = 512;
    const W = Math.min(6, lo1 - lo0) * PX, H = Math.min(5, la1 - la0) * PX, d = new Uint16Array(W * H);
    const tex = new THREE.DataTexture(d, W, H, THREE.RedFormat, THREE.HalfFloatType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    this.regionTex = tex;
    this.regUniform = { value: new THREE.Vector4() };
    const h = this._startHint();
    this._regionWindow(h[0], h[1], true);
    return tex;
  }

  _earthClouds() {
    const m = this.clouds.march;
    if (!m) return;
    m.uniforms.uEReg = this.regUniform;
    m.fragmentShader = m.fragmentShader
      .replace('uniform sampler2D uHeightTex;', 'uniform sampler2D uHeightTex; uniform vec4 uEReg;')
      .replace('textureLod(uHeightTex, (p.xz + 40960.0) / 81920.0, 0.0).r', 'textureLod(uHeightTex, (p.xz - uEReg.xy) / uEReg.zw, 0.0).r')
      .replace('abs(p.x) < 40900.0 && abs(p.z) < 40900.0', 'p.x > uEReg.x && p.x < uEReg.x + uEReg.z && p.z > uEReg.y && p.z < uEReg.y + uEReg.w');
    m.needsUpdate = true;
  }

  _regionCover(S) {
    const b = this.bounds, d = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const wx = b.minX + (x + 0.5) / S * (b.maxX - b.minX), wz = b.minZ + (y + 0.5) / S * (b.maxZ - b.minZ);
      const t = this.tileSet.tileAt(wx, wz);
      if (!t) continue;
      const k = (y * S + x) * 4;
      d[k] = t.coverAt(wx, wz, 0) * 255; d[k + 1] = t.coverAt(wx, wz, 1) * 255; d[k + 2] = t.coverAt(wx, wz, 2) * 255; d[k + 3] = 128;
    }
    return d;
  }

  // Airfields far away are not drawn: from a cockpit at LTBA sixty draw calls went into runways 100-900 km away. (The ground
  // picture shows an airfield anyway; the runway with its markings comes in at 40 km, from high up at 70.)
  _farApts(p) {
    this._aptG ||= this.airports.map((a) => [a, restHidden(this.airportBuilder.group.children.find((c) => c.name === a.id || c.name === a.id + '-plane'))]).filter((q) => q[1]);
    const R = 40000 + Math.max(0, p.y) * 3;
    for (const [a, g] of this._aptG) g.visible = Math.hypot(a.x - p.x, a.z - p.z) < R + (a._radius || 0);
  }

  _updateApts(p) {
    const arr = this.airports.map((a) => [a, Math.hypot(a.x - p.x, a.z - p.z)]).sort((a, b) => a[1] - b[1]).slice(0, 8);
    arr.forEach(([a], i) => this.aptUniform.value[i].set(a.x, a.z, a._radius));
    this.aptN.value = arr.length;
  }

  // ---------------------------------------------------------------- contract API
  terrainHeight(x, z) {
    const t = this.tileSet.tileAt(x, z);
    return t ? t.heightAt(x, z) : -60;
  }

  groundAt(x, z) {
    for (const a of this.airports) {
      const dx = x - a.x, dz = z - a.z;
      if (dx * dx + dz * dz > a._radius * a._radius) continue;
      let best = null;
      for (const p of a._paved) if (inRect(p, x, z) && (!best || p.top > best.top)) best = p;
      if (best) {
        const grass = best.surface === 'grass';
        return { height: best.top + fieldOffset(a, x, z), surface: grass ? 'grass' : best.surface === 'concrete' ? 'concrete' : 'asphalt', water: false, grass, paved: !grass };
      }
      // OSM aprons / taxiways: drawn on the (flattened) terrain; the field plane while the tile is still loading
      const op = osmPavedAt(a, x, z);
      if (op) {
        const t = this.tileSet.tileAt(x, z);
        return { height: t ? t.heightAt(x, z) : a.elev + fieldOffset(a, x, z), surface: op === 1 ? 'concrete' : 'asphalt', water: false, grass: false, paved: true };
      }
    }
    const t = this.tileSet.tileAt(x, z);
    if (!t) return { height: 0, surface: 'water', water: true, grass: false, paved: false };
    const h = t.heightAt(x, z);
    if (h < 0) return { height: 0, surface: 'water', water: true, grass: false, paved: false };
    if (h > 0.8 && t.waterAt(x, z) > 0.5) return { height: h, surface: 'water', water: true, grass: false, paved: false };
    const e = 8, sl = Math.hypot(t.heightAt(x + e, z) - t.heightAt(x - e, z), t.heightAt(x, z + e) - t.heightAt(x, z - e)) / (2 * e);
    const built = t.coverAt(x, z, 1) > 0.6;
    const dirt = h < 1.5 || sl > 0.45 || h > 2300;
    return { height: h, surface: built ? 'asphalt' : dirt ? 'dirt' : 'grass', water: false, grass: !dirt && !built, paved: built };
  }

  mapCanvas() {
    if (this._map) return this._map;
    const S = 512, c = document.createElement('canvas');
    const b = this.bounds, asp = (b.maxZ - b.minZ) / (b.maxX - b.minX);
    c.width = S; c.height = Math.round(S * asp);
    const g = c.getContext('2d'), img = g.createImageData(c.width, c.height);
    const ov = this.overview?.painter(this);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < S; x++) {
      const wx = b.minX + (x + 0.5) / S * (b.maxX - b.minX), wz = b.minZ + (y + 0.5) / c.height * (b.maxZ - b.minZ);
      if (ov) { ov.paint(wx, wz, img.data, (y * S + x) * 4, 0); continue; }
      const h = this.terrainHeight(wx, wz), t = this.tileSet.tileAt(wx, wz);
      let col = h < 0 ? [150, 190, 222] : [180 + Math.min(60, h * 0.05), 200 - Math.min(30, h * 0.02), 150];
      if (t && h >= 0) { const f = t.coverAt(wx, wz, 0), u = t.coverAt(wx, wz, 1); col = col.map((v, k) => v * (1 - f * 0.5) + [110, 160, 105][k] * f * 0.5); col = col.map((v, k) => v * (1 - u * 0.7) + [225, 190, 170][k] * u * 0.7); }
      const k = (y * S + x) * 4;
      img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#4a1a5a'; g.font = 'bold 10px sans-serif';
    for (const a of this.airports.filter((q) => q.type !== 'small_airport')) {
      const X = (a.x - b.minX) / (b.maxX - b.minX) * S, Y = (a.z - b.minZ) / (b.maxZ - b.minZ) * c.height;
      g.beginPath(); g.arc(X, Y, 4, 0, 6.283); g.fill(); g.fillText(a.id, X + 5, Y - 3);
    }
    this._map = c;
    return c;
  }

  _applyEnv(force) {
    super._applyEnv(force);
    // clear / few: crisper low-level air (the Marmara summer haze sits low); scattered and worse unchanged
    const cl = this.env.clouds || 'clear', k = cl === 'clear' ? 0.62 : cl === 'few' ? 0.72 : 1;
    U.uFogDensity.value *= k;
    U.uHazeH.value = cl === 'clear' || cl === 'few' ? 1100 : 1500;
    U.uHazeFar.value = 1 / 62000; // tiles are loaded within 60 km
  }

  // colour of the deep water where the camera is: Aegean and Mediterranean clear blue, Marmara and Black Sea darker and greener
  _seaColour(cp, k) {
    const [lat, lon] = this.geo.toLatLon(cp.x, cp.z), S = THREE.MathUtils.smoothstep;
    const bs = S(lat, 40.75, 41.25) * S(lon, 27.6, 28.4), mr = S(lat, 40.15, 40.45) * (1 - S(lat, 41.0, 41.2)) * S(lon, 26.5, 27.1) * (1 - S(lon, 29.8, 30.2)) * (1 - bs);
    const c = (this._sc || (this._sc = new THREE.Vector3())).set(0.0030, 0.0190, 0.0500).multiplyScalar(1 - Math.min(1, bs + mr));
    c.x += 0.0036 * bs + 0.0045 * mr; c.y += 0.0215 * bs + 0.0225 * mr; c.z += 0.0370 * bs + 0.0350 * mr;
    SEA.uSeaDeep.value.lerp(c, k);
  }

  update(dt, camera, focus) {
    if (!this._ready) return;
    const cp = (camera || this.camera).position;
    this._farApts(cp);
    if ((this._aptTick || 0) % 30 === 0) this._seaColour(cp, this._sc ? 0.25 : 1);
    if ((this._aptTick = (this._aptTick || 0) + 1) % 60 === 1) this._updateApts(cp);
    if (this._aptTick % 20 === 5) { this._stream(cp); this._regionWindow(cp.x, cp.z); }
    // the haze layer sits on the ground, not on sea level: over the Anatolian plateau (~900-1100 m) the far terrain
    // needs the same aerial perspective as on the coast. Floor = a smoothed regional ground level around the camera.
    if (this._aptTick % 15 === 3 || this._hazeBase == null) {
      let s = 0;
      for (const [ox, oz] of [[0, 0], [6000, 0], [-6000, 0], [0, 6000], [0, -6000]]) s += Math.max(0, this.terrainHeight(cp.x + ox, cp.z + oz));
      this._hazeT = Math.max(0, s / 5 - 150);
      if (this._hazeBase == null) this._hazeBase = this._hazeT;
    }
    this._hazeBase += (this._hazeT - this._hazeBase) * Math.min(1, (dt || 0.016) * 0.3);
    U.uHazeBase.value = this._hazeBase;
    { // so do the clouds: their base is a height above the ground (METAR), not above the sea
      const A = U.uCloudA.value, b = (this.env.cloudBase || 1500) + this._hazeBase, d = b - A.x;
      if (Math.abs(d) > 0.5) { A.x += d; A.y += d; }
    }
    this.terrain.pxK = this.renderer.getDrawingBufferSize(this._sz2 ||= new THREE.Vector2()).y / (2 * Math.tan(((camera || this.camera).fov || 60) * Math.PI / 360));
    super.update(dt, camera, focus);
    this.osm.update(cp);
    this.lmk.update(cp); this.aptm.update(cp);
    this.photo.update(cp);
    if (this.aerial) { this.aerial.start(); this.aerial.update(cp, Math.max(2, cp.y - this.terrainHeight(cp.x, cp.z))); }
    this.aptGen.update(cp);
  }
}
