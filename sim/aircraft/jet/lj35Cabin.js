// Baked daylight of the Learjet 35A's cabin (tools/gltf/lj35_cabin.mjs -> assets/models/lj35_cabin.bin). The flight deck is put
// together in the page (model + lj35Interior.js), so the parts are found by "mesh name#number of vertices" (pageCabin.js).
// Null without the file: then the older contact shading stays in use. flood: materials that glow with the panel light at night.
import { pageCabin } from '../pageCabin.js';

const FILE = new URL('../../../assets/models/lj35_cabin.bin', import.meta.url).href;
export const lj35Cabin = (model, { flood = null } = {}) => pageCabin(model, FILE, { key: (o) => `${o.name}#${o.geometry.attributes.position.count}`, gain: 2.1, flood });
