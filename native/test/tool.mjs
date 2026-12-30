// Starts the language's tool: rpp(['build', 'x.rpp'], folder). It lies in _dbg/rpp here; elsewhere RPP=<path of rainpack.exe>.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const own = path.resolve('_dbg/rpp'), exe = process.env.RPP || `${own}/bin/rainpack.exe`, env = { ...process.env, RAINPACK_NO_PATH: '1', RAINPACK_NO_CODE: '1' };
if (!process.env.RPP) { env.RAINPACK_HOME = `${own}/home`; const p = Object.keys(env).find((k) => k.toUpperCase() === 'PATH'); env[p] = `${own}/bin;${own}/gcc/mingw64/bin;${env[p]}`; }
export const rpp = (words, cwd) => { try { return execFileSync(fs.realpathSync(exe), words, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { console.error(`${e.stdout || ''}${e.stderr || ''}`.split('\n').slice(0, 40).join('\n')); process.exit(1); } };
// The compiled form of a test program: build('groundcheck') gives the path of the .exe; compiled again only when a source has changed.
export const build = (name) => {
  const src = [['native/src', fs.readdirSync('native/src').filter((f) => f.endsWith('.rpp'))], ['native/test', [name + '.rpp']]].flatMap(([d, l]) => l.map((f) => [f, fs.readFileSync(`${d}/${f}`, 'utf8')])), texts = new Map(src.map(([f, t]) => [f.slice(0, -4), t]));
  const used = new Set(), walk = (n) => { if (used.has(n) || !texts.has(n)) return; used.add(n); for (const m of texts.get(n).matchAll(/^pack (\w+);/gm)) walk(m[1]); }; walk(name); // only what it uses
  const key = createHash('sha1').update([...used].sort().map((n) => n + texts.get(n)).join('\0')).digest('hex').slice(0, 12), dir = `native/test/build/${name}-${key}`, out = path.resolve(dir, name + '.exe');
  if (fs.existsSync(out)) return out;
  for (const d of fs.existsSync('native/test/build') ? fs.readdirSync('native/test/build') : []) if (d.startsWith(name + '-')) fs.rmSync(`native/test/build/${d}`, { recursive: true });
  fs.mkdirSync(dir, { recursive: true }); for (const n of used) fs.writeFileSync(`${dir}/${n}.rpp`, texts.get(n)); rpp(['build', name + '.rpp'], dir); return out;
};
