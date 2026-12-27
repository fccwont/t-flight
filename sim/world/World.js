// T-Flight 3D world: procedural archipelago with LOD terrain, physically based sky, volumetric clouds,
// water, airports with lighting and navaids, towns, roads, forests and landmarks. See sim/CONTRACT.md.
import * as THREE from 'three';
import { HALF } from './gen.js';
import { prepareWorld } from './prepare.js';
import { tileNoiseData } from './noise.js';
import { U, extendStandard } from './shaderlib.js';
import { loadTerrainArrays, loadTexture, dataTexture } from './textures.js';
import { Landcover } from './landcover.js';
import { Sky } from './sky.js';
import { createTerrainMaterial, TerrainLOD } from './terrain.js';
import { createWaterMaterial, Water } from './water.js';
import { SEA, WaveField } from './sea.js';
import { Clouds, preloadCloudNoise } from './clouds.js';
import { AirportBuilder } from './airports.js';
import { LightSet, lightUniforms } from './lights.js';
import { createBuildingMaterials } from './facades.js';
import { Roads, buildTowns, Trees, buildLandmarks, buildFarmsteads, addRoadLights } from './scenery.js';
import { NAVAID_SPECS, ILS_SPECS, frame, inRect } from './layout.js';
import { Rain } from './rain.js';
import { WorldCascades } from './cascades.js';

const DEG = Math.PI / 180;
const CLOUD_PRESETS = {
  clear: { cov: 0, thick: 1000, ci: 0.3 },
  few: { cov: 0.35, thick: 1000, ci: 0.55 },
  scattered: { cov: 0.45, thick: 1500, ci: 0.6 },
  broken: { cov: 0.6, thick: 1900, ci: 0.5 },
  overcast: { cov: 0.95, thick: 1100, ci: 0 },
};
const tick = () => new Promise((r) => setTimeout(r, 0));

export class World {
  constructor({ renderer, scene, camera, quality = 'high', skip = [], gfx = null }) {
    this.gfx = gfx || {};
    this.skip = new Set(skip);
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.root = new THREE.Group();
    this.root.name = 'world';
    this.sunDirection = new THREE.Vector3(0, 1, 0);
    this.bounds = { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF };
    this.airports = [];
    this.navaids = [];
    this.env = { time: 13.5, clouds: 'scattered', cloudBase: 1500, visibility: 30000, rain: 0, windDir: 270, windKt: 8 };
    this.time = 0;
    this._envDirty = true;
    this._windOff = new THREE.Vector2();
    this._v = new THREE.Vector3();
    this._ready = false;
  }

  exposureK = 1;
  get isNight() { return this.sky ? this.sky.night > 0.5 : false; }

  async init(progress = () => {}) {
    const P = (f, t) => { try { progress(f, t); } catch (e) { /* ignore */ } };
    const q = this.quality;
    P(0.02, 'Generating terrain');
    await tick();
    const data = prepareWorld();
    this.gen = data.gen;
    this.lakes = data.lakes;
    this.airports = data.airports;
    this.towns = data.towns;
    P(0.25, 'Land cover');
    await tick();
    const noiseData = tileNoiseData(256, 77);
    this.noiseTex = dataTexture(noiseData, 256, 256, { mip: true });
    U.uNoise.value = this.noiseTex;
    this.lc = new Landcover(this.gen, this.towns, this.airports, this.lakes, noiseData, 256);
    P(0.32, 'Loading textures');
    const tsize = q === 'high' ? 1024 : q === 'medium' ? 512 : 256;
    const [terrainTex, asph, asphN, conc, concN] = await Promise.all([
      loadTerrainArrays(this.skip.has('tex256') ? 256 : tsize, q !== 'low' && !this.skip.has('normals'), (f) => P(0.32 + f * 0.2, 'Loading textures')),
      loadTexture('asphalt_diff', tsize, true), loadTexture('asphalt_nor', tsize, false),
      loadTexture('concrete_diff', tsize, true), loadTexture('concrete_nor', tsize, false),
    ]);
    this.tex = { terrain: terrainTex, asph, asphN, conc, concN, noise: this.noiseTex };
    P(0.55, 'Sky');
    await tick();
    this.scene.add(this.root);
    this.sky = new Sky(this.renderer, q);
    this.root.add(this.sky.dome, this.sky.stars);

    // lights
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

    P(0.6, 'Terrain');
    await tick();
    this.terrainMat = createTerrainMaterial(terrainTex, {
      quality: q, landTex: this.lc.tex, gnormTex: this.lc.normalTex, towns: this.towns, airports: this.airports,
      treeFar: q === 'high' ? 4800 : q === 'medium' ? 3000 : 1100,
    });
    this.terrain = new TerrainLOD(this.gen, this.terrainMat, this.root, q, this.gfx);
    this.terrain.group.visible = !this.skip.has('terrain');
    const cp = this.camera.position;
    this.terrain.update(cp, cp, true);

    P(0.68, 'Water');
    this.waves = new WaveField(this.renderer, q);
    this.waterMat = createWaterMaterial(this.lc.heightTex, q);
    this.water = new Water(this.waterMat, this.lakes);
    this.riverMat = createWaterMaterial(this.lc.heightTex, q, true);
    this.water.addRivers(this.gen.rivers, this.riverMat);
    this.root.add(this.water.group);
    this.water.group.visible = !this.skip.has('water');

    P(0.72, 'Airports');
    await tick();
    this.lightSet = new LightSet();
    this.bmats = createBuildingMaterials(q);
    this.airportBuilder = new AirportBuilder({ gen: this.gen, quality: q, tex: this.tex, materials: this.bmats, lights: this.lightSet });
    this.root.add(this.airportBuilder.build(this.airports));

    P(0.8, 'Roads & towns');
    await tick();
    this.roads = new Roads(this.gen, this.airports);
    this.root.add(this.roads.buildMeshes(this.tex, this.bmats, this.lightSet));
    this.townGroup = buildTowns(this.towns, this.gen, this.lc, this.roads, this.airports, this.bmats, this.lightSet, q);
    this.root.add(this.townGroup);
    this.townGroup.visible = !this.skip.has('towns');
    this.farmsteads = buildFarmsteads(this.gen, this.lc, this.roads, this.airports, this.towns, this.bmats, this.lightSet, q);
    this.root.add(this.farmsteads);
    this.farmsteads.visible = !this.skip.has('towns');
    addRoadLights(this.roads, this.towns, this.gen, this.lightSet);
    this.landmarks = buildLandmarks(this.gen, this.bmats, this.lightSet, this.airports);
    this.root.add(this.landmarks);

    P(0.88, 'Forests');
    await tick();
    this.trees = new Trees(this.gen, this.lc, this.roads, this.airports, this.towns, q, this.noiseTex);
    this.root.add(this.trees.group);
    this.trees.group.visible = !this.skip.has('trees');
    this.trees.update(cp, cp, 2500); // nearest tiles now, the rest streams in over the next frames

    // lights: split into spatial chunks for culling
    this.lightPoints = this._buildLights();
    for (const p of this.lightPoints) this.root.add(p);

    P(0.93, 'Navaids');
    this._buildNavaids();

    P(0.95, 'Clouds');
    await preloadCloudNoise();
    await tick();
    this.clouds = new Clouds(this.renderer, this.root, q, this.lc.heightTex);
    if (this.gfx.cloudScale) this.clouds.scale = this.gfx.cloudScale;
    if (this.gfx.cloudSteps) this.clouds.uniforms.uSteps.value = this.clouds.steps = this.gfx.cloudSteps;
    this.rain = new Rain(q);
    this.root.add(this.rain.mesh);

    this.root.traverse((o) => o.layers.enable(5)); // far-cascade casters (terrain / tree tiles add it when built)
    this.scene.fog = new THREE.FogExp2(0x9fb4c8, 0.00004);
    this._applyEnv(true);
    this._ready = true;
    P(1, 'Ready');
  }

  // middle + far shadow boxes for the still world (terrain relief, trees, buildings, parked aircraft): see cascades.js
  _initCascades(q) {
    this.farShadowExtent = this.gfx.farShadow ?? (q === 'high' ? 2600 : q === 'medium' ? 1700 : 0);
    if (!this.farShadowExtent) return;
    this.cascades = new WorldCascades({ tile: this.gfx.farMap || 2048, mid: this.gfx.midShadow || 420, far: this.farShadowExtent });
    this.sunFar = this.cascades.light;
    this.sunFar.castShadow = this.sun.castShadow;
    this.root.add(this.sunFar, this.sunFar.target);
  }

  _buildLights() {
    const ls = this.lightSet, n = ls.count, cell = 6000;
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      const x = ls.pos[i * 3], z = ls.pos[i * 3 + 2];
      const k = Math.floor(x / cell) * 1000 + Math.floor(z / cell);
      if (!buckets.has(k)) buckets.set(k, new LightSet());
      const b = buckets.get(k);
      b.add([ls.pos[i * 3], ls.pos[i * 3 + 1], ls.pos[i * 3 + 2]], [ls.col[i * 3], ls.col[i * 3 + 1], ls.col[i * 3 + 2]], ls.size[i],
        ls.prm[i * 4], ls.prm[i * 4 + 1], ls.prm[i * 4 + 2], ls.prm[i * 4 + 3], [ls.dir[i * 3], ls.dir[i * 3 + 1], ls.dir[i * 3 + 2]]);
    }
    const out = [];
    for (const b of buckets.values()) {
      const c = [b.pos[0], 0, b.pos[2]];
      const pts = b.build(c);
      let day = false;
      for (let i = 0; i < b.count && !day; i++) day = b.prm[i * 4 + 3] > 0;
      pts.userData.day = day;
      out.push(pts);
    }
    return out;
  }

  _buildNavaids() {
    const nav = [];
    for (const s of NAVAID_SPECS) nav.push({ ...s, elev: Math.max(this.gen.surface(s.x, s.z), 0), course: null, gsAngle: null, threshold: null });
    for (const s of ILS_SPECS) {
      const a = this.airports.find((x) => x.id === s.airport);
      const r = a._rw[s.rw];
      const f = frame(r.heading), sg = s.end === 0 ? 1 : -1;
      const thx = r.cx - f.dx * sg * r.length / 2, thz = r.cz - f.dz * sg * r.length / 2;
      const course = (r.heading + (s.end ? 180 : 0)) % 360;
      // localizer antenna 300 m beyond the far end
      const lx = r.cx + f.dx * sg * (r.length / 2 + 300), lz = r.cz + f.dz * sg * (r.length / 2 + 300);
      nav.push({ type: 'ILS', id: s.id, name: `${a.name} ILS ${r.ends[s.end]}`, freq: s.freq, x: lx, z: lz, elev: a.elev, range: 33000,
        course, gsAngle: 3, threshold: [thx, a.elev + 0.05, thz], airport: a.id, runway: r.ends[s.end] });
      nav.push({ type: 'DME', id: s.id, name: `${a.name} DME ${r.ends[s.end]}`, freq: s.freq, x: lx, z: lz, elev: a.elev, range: 33000, course: null, gsAngle: null, threshold: null, airport: a.id });
      if (s.ndb) {
        const ox = thx - f.dx * sg * 7400, oz = thz - f.dz * sg * 7400;
        nav.push({ type: 'NDB', id: s.ndb.id, name: `${a.name} LOM`, freq: s.ndb.freq, x: ox, z: oz, elev: Math.max(this.gen.surface(ox, oz), 0), range: 46000, course: null, gsAngle: null, threshold: null, airport: a.id });
      }
    }
    this.navaids = nav;
  }

  // ---------------------------------------------------------------- contract API
  setEnvironment(e = {}) {
    Object.assign(this.env, e);
    this._envDirty = true;
    if (this._ready) this._applyEnv(false);
  }

  _applyEnv(force) {
    const e = this.env;
    const pre = CLOUD_PRESETS[e.clouds] || CLOUD_PRESETS.clear;
    const rain = Math.max(0, Math.min(1, e.rain || 0));
    const cov = Math.min(1, pre.cov + rain * 0.15 * (pre.cov > 0 ? 1 : 0));
    const base = e.cloudBase || 1500;
    U.uCloudA.value.set(base, base + pre.thick * (1 + rain * 0.3), cov, U.uCloudA.value.w);
    const ov = Math.min(1, THREE.MathUtils.smoothstep(cov, 0.6, 0.95) * 0.9 + rain * 0.25);
    U.uCloudB.value.z = rain;
    U.uCloudB.value.w = THREE.MathUtils.smoothstep(cov, 0.85, 0.95);
    const vis = Math.max(200, e.visibility || 30000);
    U.uFogDensity.value = 3.912 / vis * 0.6;
    const hazeM = Math.min(6, Math.max(0.45, 16000 / vis));
    this._ov = ov;
    this.sky.setState(((e.time % 24) + 24) % 24, this._ovAt(this.sky.alt), hazeM);
    this.sky.domeUniforms.uCirrus.value = (pre.ci ?? 0) * (1 - rain);
    const changed = this.sky.update(force);
    this.sunDirection.copy(this.sky.sunDir);
    if (changed) this._envT = 0;
    this.sky.updateEnv(this.scene, force);
    if (force) this.exposureK = this.sky.exposure;
    this.scene.environmentIntensity = 0.8;
    this._lightsFromSky(this.sky.overcast);
  }

  // the grey dome of a closed deck ends at its top: above it the sky is clear and the sun full
  _ovAt(alt) { const A = U.uCloudA.value; return this._ov * (1 - THREE.MathUtils.smoothstep(alt, A.y - 350, A.y)); }

  _lightsFromSky(ov) {
    const sky = this.sky;
    const sunUp = sky.sunDir.y > -0.02;
    if (sunUp) {
      this.sun.color.copy(sky.sunLight);
      this.sun.intensity = 1;
      this._lightDir = sky.sunDir;
    } else {
      // moonlight (cool, dim; brightened a bit by the night exposure adaptation)
      this.sun.color.setRGB(0.36, 0.42, 0.58).multiplyScalar(0.4 * (1 - ov * 0.8) * Math.max(0.15, sky.moonDir.y));
      this.sun.intensity = 1;
      this._lightDir = sky.moonDir;
    }
    // no shadows after sunset: faded out and no longer drawn. castShadow itself stays: a different number of shadow maps
    // recompiles every lit shader (seconds of freeze at dusk)
    const sh = this.sun.shadow;
    sh.intensity = sunUp ? THREE.MathUtils.smoothstep(sky.sunDir.y, 0.015, 0.04) : 0;
    sh.autoUpdate = sh.intensity > 0;
    if (!sh.map) sh.needsUpdate = true; // (allocated once, also when a flight starts at night)
    this.hemi.intensity = sky.night * (1 - ov * 0.5) * 0.6;
    this.hemi.color.setRGB(0.05, 0.07, 0.12);
    // twilight: cool fill from the open sky so the ground in low sun reads blue-grey, not red-brown
    const tw = (1 - THREE.MathUtils.smoothstep(sky.sunDir.y, 0.02, 0.2)) * THREE.MathUtils.smoothstep(sky.sunDir.y, -0.12, -0.02) * (1 - ov * 0.7);
    if (tw > 0.001) {
      this.hemi.color.lerp(this._twc || (this._twc = new THREE.Color()).copy(sky.zenith).multiplyScalar(2.6 / Math.max(this.hemi.intensity + tw, 1e-3)), tw / (this.hemi.intensity + tw));
      this.hemi.intensity += tw;
    }
    this.hemi.groundColor.setRGB(0.012, 0.012, 0.012);
    // FogExp2 for materials not using the world haze (both pages render linear HDR into the composer)
    this.scene.fog.color.copy(sky.horizon);
  }

  setupMaterial(material) {
    if (!material || material.userData.__worldSetup) return;
    material.userData.__worldSetup = true;
    if (material.isMeshStandardMaterial && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile && !material.userData.noWorld) {
      // adds cloud shadows + the world's aerial perspective; harmless if called twice
      try { extendStandard(material, { key: 'ext' }); material.needsUpdate = true; } catch (e) { /* ignore */ }
    }
  }

  terrainHeight(x, z) { return this.gen.surface(x, z); }

  groundAt(x, z) {
    for (const a of this.airports) {
      const dx = x - a.x, dz = z - a.z;
      if (dx * dx + dz * dz > a._radius * a._radius) continue;
      let best = null;
      for (const p of a._paved) {
        if (inRect(p, x, z) && (!best || p.top > best.top)) best = p;
      }
      if (best) {
        const grass = best.surface === 'grass';
        return { height: best.top, surface: grass ? 'grass' : best.surface === 'concrete' ? 'concrete' : 'asphalt', water: false, grass, paved: !grass };
      }
    }
    const h = this.gen.surface(x, z);
    for (const L of this.lakes) {
      if (h < L.level && Math.hypot(x - L.x, z - L.z) < L.r * 1.7) return { height: L.level, surface: 'water', water: true, grass: false, paved: false };
    }
    if (h < 0) return { height: 0, surface: 'water', water: true, grass: false, paved: false };
    const rv = this.gen.riverAt(x, z);
    if (rv && rv.d < rv.half + 1 && h < rv.lv) return { height: rv.lv, surface: 'water', water: true, grass: false, paved: false };
    if (this.roads && this.roads.dist(x, z) < 0) return { height: h + 0.05, surface: 'asphalt', water: false, grass: false, paved: true };
    const dirt = h < 2.5 || h > 1350 || this.gen.slopeAt(x, z) > 0.45;
    return { height: h, surface: dirt ? 'dirt' : 'grass', water: false, grass: !dirt, paved: false };
  }

  runwayStart(airport, runwayIndex = 0, end = 0, back = 20) {
    const a = typeof airport === 'string' ? this.airports.find((x) => x.id === airport) : airport;
    const r = a._rw[runwayIndex] || a._rw[0];
    const f = frame(r.heading), sg = end === 0 ? 1 : -1;
    const thx = r.cx - f.dx * sg * r.length / 2, thz = r.cz - f.dz * sg * r.length / 2;
    const x = thx + f.dx * sg * back, z = thz + f.dz * sg * back;
    return { pos: [x, this.groundAt(x, z).height, z], heading: (r.heading + (end ? 180 : 0)) % 360 };
  }

  nearestAirport(x, z) {
    let best = null, bd = Infinity;
    for (const a of this.airports) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < bd) { bd = d; best = a; }
    }
    return { airport: best, distance: bd };
  }

  mapCanvas() {
    if (this._map) return this._map;
    const S = 1024, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const img = g.createImageData(S, S);
    const gen = this.gen, lc = this.lc, span = 2 * HALF;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const wx = -HALF + (x + 0.5) / S * span, wz = -HALF + (y + 0.5) / S * span;
      const h = gen.finalAt(wx, wz), e = span / S;
      const hl = gen.finalAt(wx - e, wz), hu = gen.finalAt(wx, wz - e);
      const shade = Math.max(0.6, Math.min(1.35, 1 + ((hl - h) + (hu - h)) * 0.012));
      let col;
      let water = h < 0;
      for (const L of this.lakes) if (h < L.level && Math.hypot(wx - L.x, wz - L.z) < L.r * 1.6) water = true;
      if (water) { const d = Math.min(1, -h / 120); col = [150 - 60 * d, 190 - 60 * d, 222 - 40 * d]; }
      else {
        const t = Math.min(1, h / 1800);
        col = [168 + 50 * t, 196 - 10 * t, 140 + 40 * t];
        const f = lc.sample(wx, wz, 0), u = lc.sample(wx, wz, 1);
        col = col.map((v, k) => v * (1 - f * 0.6) + [110, 160, 105][k] * f * 0.6);
        col = col.map((v, k) => v * (1 - u * 0.7) + [235, 205, 170][k] * u * 0.7);
        if (h > 1400) col = [245, 245, 248];
        col = col.map((v) => v * (water ? 1 : shade));
      }
      const k = (y * S + x) * 4;
      img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const px = (x) => (x + HALF) / span * S;
    g.strokeStyle = 'rgba(160,60,40,0.85)'; g.lineWidth = 1.5;
    for (const p of this.roads.paths) { g.beginPath(); p.pts.forEach((q, i) => (i ? g.lineTo(px(q[0]), px(q[1])) : g.moveTo(px(q[0]), px(q[1])))); g.stroke(); }
    for (const a of this.airports) {
      for (const p of a._paved) {
        if (p.kind !== 'runway') continue;
        const f = frame(p.heading);
        g.strokeStyle = p.surface === 'grass' ? '#3a7d2a' : '#222';
        g.lineWidth = Math.max(2.5, p.width / span * S * 2);
        g.beginPath(); g.moveTo(px(p.cx - f.dx * p.length / 2), px(p.cz - f.dz * p.length / 2)); g.lineTo(px(p.cx + f.dx * p.length / 2), px(p.cz + f.dz * p.length / 2)); g.stroke();
      }
      g.strokeStyle = '#7a2a8a'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(px(a.x), px(a.z), 11, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#4a1a5a'; g.font = 'bold 12px sans-serif';
      g.fillText(`${a.id}`, px(a.x) + 13, px(a.z) - 4);
      g.font = '10px sans-serif'; g.fillText(`${a.name} ${Math.round(a.elev * 3.281)}ft`, px(a.x) + 13, px(a.z) + 8);
    }
    for (const n of this.navaids) {
      if (n.type === 'DME') continue;
      const X = px(n.x), Y = px(n.z);
      g.strokeStyle = n.type === 'NDB' ? '#8a4a1a' : n.type === 'ILS' ? '#2a6a2a' : '#1a3a8a';
      g.fillStyle = g.strokeStyle;
      if (n.type === 'ILS') {
        const f = frame((n.course + 180) % 360);
        g.beginPath(); g.moveTo(px(n.threshold[0]), px(n.threshold[2]));
        g.lineTo(px(n.threshold[0] + f.dx * 14000 + f.rx * 900), px(n.threshold[2] + f.dz * 14000 + f.rz * 900));
        g.lineTo(px(n.threshold[0] + f.dx * 14000 - f.rx * 900), px(n.threshold[2] + f.dz * 14000 - f.rz * 900)); g.closePath();
        g.globalAlpha = 0.25; g.fill(); g.globalAlpha = 1; g.stroke();
        continue;
      }
      g.lineWidth = 1.5;
      if (n.type === 'NDB') { g.beginPath(); g.arc(X, Y, 5, 0, 6.283); g.stroke(); g.beginPath(); g.arc(X, Y, 1.5, 0, 6.283); g.fill(); }
      else { g.beginPath(); for (let k = 0; k <= 6; k++) { const an = k / 6 * 6.283; g[k ? 'lineTo' : 'moveTo'](X + Math.cos(an) * 7, Y + Math.sin(an) * 7); } g.stroke(); g.beginPath(); g.arc(X, Y, 22, 0, 6.283); g.globalAlpha = 0.4; g.stroke(); g.globalAlpha = 1; }
      g.font = '10px sans-serif';
      g.fillText(`${n.id} ${n.type === 'NDB' ? n.freq : n.freq.toFixed(2)}`, X + 8, Y + 14);
    }
    g.fillStyle = '#333'; g.font = 'italic 11px serif';
    for (const t of this.towns) g.fillText(t.name, px(t.x) - 15, px(t.z) + 3);
    this._map = c;
    return c;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, camera, focus) {
    if (!this._ready) return;
    camera = camera || this.camera;
    focus = focus || camera.position;
    dt = Math.min(Math.max(dt || 0, 0), 0.25);
    this.time += dt;
    U.uTime.value = this.time;
    const e = this.env;
    // wind drifts the clouds (wind FROM windDir)
    const wd = (e.windDir || 0) * DEG, ws = (e.windKt || 0) * 0.514 * 1.6 + 2;
    this._windOff.x -= Math.sin(wd) * ws * dt;
    this._windOff.y += Math.cos(wd) * ws * dt;
    U.uCloudB.value.x = this._windOff.x; U.uCloudB.value.y = this._windOff.y;
    this.waves.update(this.time, -Math.sin(wd), Math.cos(wd), (e.windKt || 0) * 0.514, camera.position.y);
    { // what glitters on the water: the sun, after dusk the moon
      const day = this.sunDirection.y > -0.02;
      SEA.uSeaL.value.copy(this._lightDir || this.sunDirection);
      if (day) SEA.uSeaLc.value.copy(U.uSunColor.value); else SEA.uSeaLc.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    }
    U.uCamPos.value.copy(camera.position);

    // sun & shadows (shadow box follows the focus, snapped to texels)
    const L = this._lightDir || this.sunDirection;
    const ext = this.shadowExtent, sm = this.sun.shadow.mapSize.x, texel = (2 * ext) / sm;
    const T = this._tmp || (this._tmp = { up: new THREE.Vector3(), right: new THREE.Vector3(), up2: new THREE.Vector3() });
    const up = Math.abs(L.y) > 0.99 ? T.up.set(1, 0, 0) : T.up.set(0, 1, 0);
    const right = T.right.crossVectors(up, L).normalize(), up2 = T.up2.crossVectors(L, right);
    const fr = Math.round(focus.dot(right) / texel) * texel, fu = Math.round(focus.dot(up2) / texel) * texel, fl = focus.dot(L);
    const c = right.multiplyScalar(fr).add(up2.multiplyScalar(fu)).addScaledVector(L, fl);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(L, 3000);
    this.sun.target.updateMatrixWorld();
    // depth offset in metres for this box (main.js shrinks it to a few metres inside a cockpit): a little more than one texel
    // spans in depth on level ground, so shadows start at the foot of what casts them
    // The box is a column along the light, and every house, tree tile and hill it touches is drawn into this map in every frame. So it
    // is only as long as needed. Below the aircraft: a cockpit needs itself and the ground it stands on, the view from outside the
    // aircraft's shadow on the ground; the ground beyond has its shadows from the world cascades (shaderlib FAR_SHADOW). Toward the
    // sun: near the ground buildings may shade the aircraft, higher up nothing does
    const sc = this.sun.shadow.camera, pit = ext < 30, high = focus.y - (this.groundAt(focus.x, focus.z)?.height ?? 0) > (this._shHigh ? 180 : 220);
    this._shHigh = high;
    const sn = 3000 - (high ? (pit ? 70 : 110) : pit ? 500 : 900), sf = 3000 + (pit ? 70 : 900);
    if (sc.far !== sf || sc.near !== sn) { sc.near = sn; sc.far = sf; sc.updateProjectionMatrix(); }
    this.sun.shadow.bias = -Math.min(2, (ext > 30 ? 0.04 : 0.006) + texel * 0.95 * Math.sqrt(Math.max(0, 1 - L.y * L.y)) / Math.max(L.y, 0.05)) / (sc.far - sc.near);
    // standing still, the near box is redrawn every other frame on the cheaper presets (a third of the calls at a big apron);
    // the world boxes take the frames in between
    const on = this.sun.castShadow && this.sun.shadow.intensity > 0, F = this._nearF || (this._nearF = new THREE.Vector4(1e9, 0, 0, 0));
    const half = on && this.gfx.tier !== 'high' && Math.hypot(focus.x - F.x, focus.y - F.y, focus.z - F.z) < 0.02 && F.w === ext;
    F.set(focus.x, focus.y, focus.z, ext);
    this._nearSkip = half && !this._nearSkip;
    this.sun.shadow.autoUpdate = on && !half;
    if (half && !this._nearSkip) this.sun.shadow.needsUpdate = true;
    if (!half || this._nearSkip) this.cascades?.update(camera, L, on); else if (this.cascades) this.cascades.shadow.needsUpdate = false;

    this.terrain.update(camera.position, focus);
    // town buildings beyond a preset-dependent range are sub-pixel (the terrain paints the urban ground): skip them
    if ((this._townTick = (this._townTick || 0) + 1) % 15 === 1 && this.townGroup) {
      const far = Math.max(15000, (this.gfx.airportDetail || 9000) * 2.5), cp = camera.position;
      for (const m of this.townGroup.children) { const t = m.userData.town; if (t) m.visible = Math.hypot(t.x - cp.x, t.z - cp.z) - t.r < far; }
    }
    this.trees.update(camera.position, focus, this.quality === 'low' ? 30 : 3);
    this.water.follow(camera);
    this.sky.follow(camera);
    this.airportBuilder.update(dt, this.time, e.windDir || 0, e.windKt || 0, camera.position, this.gfx.airportDetail);
    this.landmarks.userData.update(this.time, this.sky.night);

    const size = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2()));
    lightUniforms.uScale.value = size.y / (2 * Math.tan((camera.fov || 60) * DEG / 2));
    lightUniforms.uPix.value = this.renderer.getPixelRatio();
    // runway/taxi lights are switched on at night and in low visibility
    lightUniforms.uLightsOn.value = Math.max(this.sky.night, 1 - THREE.MathUtils.smoothstep(e.visibility || 30000, 3000, 8000), U.uCloudB.value.w * 0.5);
    // daylight with the lights off: only chunks holding always-on lights (PAPI, beacons, obstruction) are drawn
    const lightsAct = lightUniforms.uLightsOn.value > 0.001 || this.sky.night > 0.001;
    // (by day a PAPI or an approach light is lost in the haze after some 15 km; at night an airfield is a glimmer below the horizon after 150)
    for (const p of this.lightPoints) p.visible = (lightsAct || p.userData.day) && Math.hypot(p.position.x - camera.position.x, p.position.z - camera.position.z) < (lightsAct ? 150000 : 18000);
    this.sky.starUniforms.uPix.value = this.renderer.getPixelRatio();

    // FogExp2 density for foreign materials (approximate the height-integrated haze at the camera altitude)
    const hk = Math.exp(-Math.max(camera.position.y, 0) / U.uHazeH.value) * 0.92 + 0.08;
    this.scene.fog.density = U.uFogDensity.value * hk * 0.8;

    // the sky is baked for the observer altitude (deeper blue zenith up high); re-bake in 250 m steps
    const alt = Math.min(14000, Math.max(0, Math.round(camera.position.y / 250) * 250));
    if (alt !== this.sky.alt) {
      this.sky.alt = alt;
      const o = this._ovAt(alt), through = Math.abs(o - this.sky.overcast) > 0.004;
      this.sky.overcast = o;
      this.sky.update();
      this.sky.updateEnv(this.scene); // (only bakes when the light changed)
      if (through) this._lightsFromSky(o);
    }
    // eye adaptation (read by main.js -> renderer.toneMappingExposure). Facing a low sun the eye closes down: the sky keeps its
    // colours instead of burning out (less so from a cockpit, where the panel has to stay readable)
    const sd = this.sunDirection, S = THREE.MathUtils.smoothstep, lk = camera.getWorldDirection(this._look || (this._look = new THREE.Vector3())).dot(sd);
    const glare = S(lk, 0.5, 0.95) * (1 - S(sd.y, 0.15, 0.55)) * S(sd.y, -0.08, 0.02) * (1 - this.sky.overcast);
    this.exposureK += (this.sky.exposure * (1 - (ext > 30 ? 0.45 : 0.2) * glare) - this.exposureK) * Math.min(1, dt * 1.5);
    this.clouds.update(camera, this.sky);
    this._rl = this._rl || new THREE.Color();
    this._rl.copy(this.sky.zenith).multiplyScalar(2).add(this.sky.horizon).multiplyScalar(0.8);
    this.rain.update(dt, this.time, camera, e.rain || 0, e.windDir || 0, e.windKt || 0, this._rl);
  }
}
