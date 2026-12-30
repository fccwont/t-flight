// Lets the data parts of the browser game run in Node: 'three' from the vendor folder, files of the project instead of a web server.
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
const at = (p) => pathToFileURL(p).href;
registerHooks({ resolve: (s, c, next) => (s === 'three' ? { url: at('vendor/three/build/three.module.js'), shortCircuit: true } : s.startsWith('three/addons/') ? { url: at('vendor/three/jsm/' + s.slice(13)), shortCircuit: true } : next(s, c)) });
globalThis.location ??= { search: '', href: at('f22.html') };
globalThis.fetch = async (u) => {
  const f = String(u).startsWith('file:') ? fileURLToPath(String(u).split('?')[0]) : String(u);
  try { return new Response(fs.readFileSync(f)); } catch { return new Response('', { status: 404 }); }
};
