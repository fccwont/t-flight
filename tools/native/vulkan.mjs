// vulkan.mjs <from> <to>: copies the sources of the native game and lets them speak with vulk.rpp instead of OpenGL:
//   glClear(…) → vulk.Clear(…), opengl.key(…) → vulk.key(…). Lines stay where they are. The constants (GL_…) stay as they are.
import fs from 'node:fs'; import path from 'node:path';
const [from, to] = process.argv.slice(2);
const SAME = new Set(['vulk', 'chip']), LEFT = new Set(['pack', 'layers', 'replay', 'tryit', 'tryit2', 'tryit3', 'tryvk', 'check']);
const BLOCKS = `// Pictures in blocks: vulk.rpp has its own program for it.
pack opengl;
pack vulk;
u32 pressed(u32 raw, u32 kind, int wide, int high, int layers, int levels, bool light) { return vulk.squeeze(raw, kind, wide, high, layers, levels, light); }
u32 press(u32 raw, int wide, int high, int levels) { return vulk.squeeze(raw, GL_TEXTURE_2D, wide, high, 1, levels, false); }
fun flood(u32 t, int level, bool depth, float* c) { unsafe { vulk.ClearTexImage(t, level, (u32) (depth ? GL_DEPTH_COMPONENT : GL_RGBA), GL_FLOAT, c); } }
fun rest() { }
`;
fs.mkdirSync(to, { recursive: true });
const names = fs.readdirSync(from).filter((f) => f.endsWith('.rpp'));
for (const f of fs.readdirSync(to)) if (f.endsWith('.rpp') && !names.includes(f)) fs.unlinkSync(path.join(to, f));
let calls = 0, changed = 0; const words = new Set([...fs.readFileSync(path.join(from, 'vulk.rpp'), 'utf8').matchAll(/^(?:fun|bool|int|u32|double|void\*|String) (\w+)\(/gm)].map((m) => m[1])), missing = new Map();
for (const f of names) {
  const name = f.slice(0, -4); let s = fs.readFileSync(path.join(from, f), 'utf8');
  if (LEFT.has(name)) { try { fs.unlinkSync(path.join(to, f)); } catch { /* was not there */ } continue; }
  if (name === 'blocks') s = BLOCKS;
  else if (!SAME.has(name)) {
    const was = s;
    s = s.split('\n').map((l) => /^\s*\/\//.test(l) ? l : l.replace(/\bgl([A-Z]\w*)(\s*\()/g, (m, w, b) => { calls++; if (!words.has(w)) missing.set(w, name); return `vulk.${w}${b}`; }).replace(/\bopengl\.(\w+)/g, (m, w) => { if (!words.has(w)) missing.set(w, name); return 'vulk.' + w; })).join('\n');
    s = s.replace('cache/programs.bin', 'shaders/programs.bin');
    if (s !== was) { changed++; if (!/^pack \w+;/m.test(s)) throw new Error(name + ' packs nothing'); s = s.replace(/^pack \w+;/m, (m) => m + ' pack vulk;'); }
  }
  const out = path.join(to, f); if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== s) fs.writeFileSync(out, s);
}
for (const [w, n] of missing) console.log(`vulk.rpp has no ${w} (${n})`);
console.log(`${changed} files, ${calls} calls`);
