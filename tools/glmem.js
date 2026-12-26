// Counts what the page allocates on the graphics card (inject with INJECT=tools/glmem.js in tools/gpuperf.js); __glmem() -> report
(() => {
  const P = WebGL2RenderingContext.prototype, T = new Map(), B = new Map(), R = new Map(); let bt = {}, bb = {}, br = null, unit = 0;
  const G = WebGL2RenderingContext, comp = (f) => ({ [G.R8]: 1, [G.RG8]: 2, [G.RGBA8]: 4, [G.SRGB8_ALPHA8]: 4, [G.RGB8]: 4, [G.RGBA16F]: 8, [G.R16F]: 2, [G.RG16F]: 4, [G.R32F]: 4, [G.RGBA32F]: 16, [G.R11F_G11F_B10F]: 4, [G.DEPTH_COMPONENT24]: 4, [G.DEPTH_COMPONENT32F]: 4, [G.DEPTH24_STENCIL8]: 4, [G.DEPTH32F_STENCIL8]: 8, 0x83F0: 0.5, 0x83F1: 0.5, 0x83F3: 1, 0x8E8C: 1, 0x8E8D: 1, 0x8C4D: 0.5, 0x8C4F: 1, [G.DEPTH_COMPONENT16]: 2 }[f] ?? 4);
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { try { f.call(this, ...a); } catch {} return o.apply(this, a); }; };
  const cur = (t) => T.get(bt[unit + ':' + ([G.TEXTURE_CUBE_MAP_POSITIVE_X, 0x8516, 0x8517, 0x8518, 0x8519, 0x851a].includes(t) ? G.TEXTURE_CUBE_MAP : t)]);
  const who = () => (new Error().stack || '').split('\n').slice(3).map((l) => (l.match(/\/([\w.]+\.js):(\d+)/) || []).slice(1).join(':')).filter((x) => x && !/^three|glmem/.test(x)).slice(0, 2).join('<') || 'three';
  wrap('activeTexture', (u) => { unit = u; });
  wrap('bindTexture', (t, x) => { bt[unit + ':' + t] = x; if (x && !T.has(x)) T.set(x, { b: 0 }); });
  wrap('texStorage2D', (t, l, f, w, h) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i); Object.assign(cur(t), { b: s * comp(f) * (t === G.TEXTURE_CUBE_MAP ? 6 : 1), k: `${w}x${h}`, f, who: who() }); });
  wrap('texStorage3D', (t, l, f, w, h, d) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * (t === G.TEXTURE_3D ? Math.max(1, d >> i) : d); Object.assign(cur(t), { b: s * comp(f), k: `${w}x${h}x${d}`, f, who: who() }); });
  wrap('texImage2D', (t, l, f, ...r) => { if (l) return; const im = r.length > 3 ? { width: r[0], height: r[1] } : r[2]; Object.assign(cur(t), { b: im.width * im.height * comp(f) * 1.33, k: `${im.width}x${im.height}i`, f, who: who() }); });
  wrap('deleteTexture', (x) => T.delete(x));
  wrap('bindBuffer', (t, x) => { bb[t] = x; });
  wrap('bufferData', (t, d) => { B.set(bb[t], { b: typeof d === 'number' ? d : d.byteLength, who: who() }); });
  wrap('deleteBuffer', (x) => B.delete(x));
  wrap('bindRenderbuffer', (t, x) => { br = x; });
  wrap('renderbufferStorage', (t, f, w, h) => R.set(br, { b: w * h * comp(f), k: `${w}x${h}` }));
  wrap('renderbufferStorageMultisample', (t, n, f, w, h) => R.set(br, { b: w * h * comp(f) * Math.max(1, n), k: `${w}x${h}x${n}` }));
  window.__glmem = (n = 22) => {
    const mb = (m) => Math.round([...m.values()].reduce((a, x) => a + x.b, 0) / 1e6), g = {};
    for (const x of T.values()) { const k = `${x.k} fmt${(x.f || 0).toString(16)} ${x.who}`; (g[k] ??= [0, 0]); g[k][0]++; g[k][1] += x.b; }
    const gb = {}; for (const x of B.values()) { (gb[x.who] ??= [0, 0]); gb[x.who][0]++; gb[x.who][1] += x.b; }
    const top = (o, c) => Object.entries(o).sort((a, b) => b[1][1] - a[1][1]).slice(0, c).map(([k, v]) => `   ${Math.round(v[1] / 1e6)} MB  ${v[0]}x  ${k}`).join('\n');
    return `GLMEM textures ${mb(T)} MB (${T.size}), buffers ${mb(B)} MB (${B.size}), renderbuffers ${mb(R)} MB\n${top(g, n)}\n  buffers:\n${top(gb, 6)}`;
  };
})();
