// The JavaScript version of a native source file, loaded into Node. The functions of C it needs get JavaScript's own bodies.
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { rpp } from './tool.mjs';
export function web(host, fills = {}) {
  const B = 'native/test/build/' + process.pid; fs.mkdirSync(B, { recursive: true });
  for (const f of ['flight.rpp', 'spec.rpp', 'fcs.rpp', 'engine.rpp']) fs.copyFileSync('native/src/' + f, `${B}/${f}`);
  // the functions of C become placeholders whose bodies are filled in below
  fs.writeFileSync(`${B}/mx.rpp`, fs.readFileSync('native/src/mx.rpp', 'utf8').replace(/^extern double (\w+)\(double x\);/gm, 'double $1(double x) { return x; }'));
  // its main program is only for the compiled one (files and words of the command line do not exist in a browser)
  fs.writeFileSync(`${B}/${host}.rpp`, fs.readFileSync('native/test/' + host + '.rpp', 'utf8').replace(/^pack os;\n/m, '').replace(/\nfun main\(\) \{[\s\S]*?\n\}/, '\nfun main() { }'));
  rpp(['web', host + '.rpp'], B);
  let app = fs.readFileSync(`${B}/${host}-web/app.js`, 'utf8'); fs.rmSync(B, { recursive: true });
  const fill = (name, body) => {
    const at = new RegExp(`(function f\\d+\\(([^)]*)\\) \\{ // ${name}\\n)[\\s\\S]*?\\n\\}`), m = app.match(at);
    if (!m) throw new Error('no function ' + name);
    app = app.replace(at, (_, head) => `${head}${body(m[2].split(', '))}\n}`);
  };
  for (const f of ['asin', 'acos', 'atan', 'exp', 'log', 'tanh']) fill(f, ([x]) => `return Math.${f}(${x});`);
  for (const k in fills) fill(k, fills[k]);
  globalThis.window = globalThis; globalThis.require = createRequire(import.meta.url);
  vm.runInThisContext(app, { filename: 'app.js' });
}
