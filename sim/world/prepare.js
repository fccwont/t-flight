// Deterministic world data preparation (no GPU): terrain model, lakes, airports, towns.
import { TerrainGen } from './gen.js';
import { LAKE_SPECS, TOWN_SPECS, buildAirports } from './layout.js';

export function prepareWorld(progress = () => {}) {
  const gen = new TerrainGen(1977);
  gen.buildMacro();
  progress(0.5);
  const lakes = LAKE_SPECS.map((l, i) => ({ ...l, level: Math.max(2, Math.round(gen.macroAt(l.x, l.z)) + 1), ph: i * 1.7 + 0.4 }));
  gen.lakes = lakes;
  const airports = buildAirports(gen);
  gen.buildRivers(airports, TOWN_SPECS);
  gen.buildFinal();
  const towns = TOWN_SPECS.map((t) => ({ ...t, elev: gen.finalAt(t.x, t.z) }));
  progress(1);
  return { gen, lakes, airports, towns };
}
