// what pack_jetpit.mjs expects for the F/A-18C: an empty source, because the office is made of single parts (f18_pit.mjs). The light blockers
// are the outside model as pack_jet.mjs leaves it (_dbg/jets/work/f18_ext0.glb).
import { Document, NodeIO } from '@gltf-transform/core';
const d = new Document(); d.createBuffer(); d.createScene().addChild(d.createNode('animated')); await new NodeIO().write('_dbg/jets/work/f18_pit0.glb', d);
