// In-page frame profiler (evaluated by tools/gpuperf.js). Needs window.sim = { renderer, composer?, world }.
// window.__perf.start() → begin sampling; window.__perf.stop() → { fps, ms percentiles, cpu ms per label, gpu ms per
// label (EXT_disjoint_timer_query_webgl2), draw calls / triangles, memory }.
(() => {
  if (window.__perf) return 'already';
  const S = window.sim, R = S.renderer, gl = R.getContext();
  S.dynRes?.disableTimer?.(); // its timer query would nest with ours
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?';
  let on = false, stack = [], cur = null, pending = [], pool = [];
  const gpu = {}, cpu = {}, frames = [], info = { calls: 0, tris: 0, n: 0, maxCalls: 0, maxTris: 0 };
  const beginQ = (label) => {
    if (!ext || !on) return;
    const q = pool.pop() || gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    cur = { q, label };
  };
  const endQ = () => {
    if (!cur) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pending.push(cur);
    cur = null;
  };
  const push = (label) => { endQ(); stack.push(label); beginQ(label); };
  const pop = () => { endQ(); stack.pop(); if (stack.length) beginQ(stack[stack.length - 1]); };
  const wrap = (obj, key, label) => {
    const f = obj[key];
    if (!f || f.__wrapped) return;
    const w = function (...a) {
      const t0 = performance.now();
      push(label);
      try { return f.apply(this, a); } finally {
        pop();
        if (on) cpu[label] = (cpu[label] || 0) + performance.now() - t0;
      }
    };
    w.__wrapped = true;
    obj[key] = w;
  };
  // world update (includes the cloud raymarch render + sky env bakes)
  R.info.autoReset = false;
  { const f = S.world.update; S.world.update = function (...a) { R.info.reset(); return f.apply(this, a); }; }
  wrap(S.world, 'update', 'world.update');
  if (S.world.clouds) wrap(S.world.clouds, 'update', 'clouds');
  if (S.world.sky) wrap(S.world.sky, 'updateEnv', 'skyEnv');
  wrap(R.shadowMap, 'render', 'shadow');
  if (S.composer) {
    const names = {};
    for (const p of S.composer.passes) {
      let n = p.constructor.name;
      if (n === 'ShaderPass') n = p.material?.name || (p.uniforms?.uSun ? 'shafts' : p.uniforms?.uSharp ? 'grade' : p.uniforms?.uHeat ? 'heat' : 'shader');
      names[n] = (names[n] || 0) + 1;
      wrap(p, 'render', names[n] > 1 ? n + names[n] : n);
    }
    wrap(S.composer, 'render', 'composer');
  } else {
    // top-level scene render only (nested renders are inside other labels)
    const f = R.render;
    R.render = function (sc, cam) { return stack.length ? f.call(this, sc, cam) : (push('scene'), (() => { try { return f.call(this, sc, cam); } finally { pop(); } })()); };
  }
  if (S.ac && S.ac.update) wrap(S.ac, 'update', 'aircraft.update');
  // draw-call breakdown by top-level group (prefix S: = shadow pass)
  const by = {}, tby = {};
  const top = (o) => {
    if (o.__top) return o.__top;
    let n = o, path = [];
    while (n) { path.push(n.name || n.type); if (n.parent === S.world.root || n.parent === S.scene || !n.parent) break; n = n.parent; }
    const nm = (n && n.name) || (n && n.type) || '?';
    return (o.__top = nm === 'Group' || nm === 'Object3D' ? nm + '/' + (path[path.length - 2] || '') : nm);
  };
  { const f = R.renderBufferDirect; R.renderBufferDirect = function (cam, sc, g, m, o, gr) { if (on) { const k = (stack.includes('shadow') ? 'S:' : '') + top(o); by[k] = (by[k] || 0) + 1; const t = ((g.index ? g.index.count : g.attributes.position?.count || 0) / 3) * (o.isInstancedMesh ? o.count : 1) * (gr ? Math.min(1, gr.count / Math.max(1, g.index ? g.index.count : g.attributes.position.count)) : 1); tby[k] = (tby[k] || 0) + t; } return f.apply(this, arguments); }; }
  // per-frame bookkeeping in our own rAF (fires right after the game's frame)
  let last = 0;
  const poll = () => {
    if (!ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    const keep = [];
    for (const p of pending) {
      if (gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) {
        if (!disjoint) gpu[p.label] = (gpu[p.label] || 0) + gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6;
        pool.push(p.q);
      } else keep.push(p);
    }
    pending = keep;
  };
  const tick = (t) => {
    if (on) {
      if (last) frames.push(t - last);
      const r = R.info.render;
      info.calls += r.calls; info.tris += r.triangles; info.n++;
      info.maxCalls = Math.max(info.maxCalls, r.calls); info.maxTris = Math.max(info.maxTris, r.triangles);
    }
    last = t;
    poll();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__perf = {
    gpuName, timer: !!ext,
    start() { on = true; for (const k in by) delete by[k]; for (const k in tby) delete tby[k]; frames.length = 0; for (const k in gpu) delete gpu[k]; for (const k in cpu) delete cpu[k]; Object.assign(info, { calls: 0, tris: 0, n: 0, maxCalls: 0, maxTris: 0 }); last = 0; this.t0 = performance.now(); },
    stop() {
      on = false;
      const n = frames.length, s = frames.slice().sort((a, b) => a - b);
      const pct = (p) => s[Math.min(n - 1, Math.floor(n * p))] || 0;
      const avg = frames.reduce((a, b) => a + b, 0) / Math.max(1, n);
      const per = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / Math.max(1, n)).toFixed(2)]));
      const m = R.info.memory;
      return {
        frames: n, fps: +(1000 / avg).toFixed(1), ms: +avg.toFixed(1), p50: +pct(0.5).toFixed(1), p95: +pct(0.95).toFixed(1), p99: +pct(0.99).toFixed(1),
        hitches: frames.filter((f) => f > 50).length, max: +(s[n - 1] || 0).toFixed(0),
        calls: Math.round(info.calls / Math.max(1, info.n)), maxCalls: info.maxCalls, Mtris: +(info.tris / Math.max(1, info.n) / 1e6).toFixed(2), maxMtris: +(info.maxTris / 1e6).toFixed(2),
        cpu: per(cpu), gpu: per(gpu), ktris: Object.fromEntries(Object.entries(tby).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v / Math.max(1, n) / 1000)])), by: Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, Math.round(v / Math.max(1, n))])),
        pr: +R.getPixelRatio().toFixed(2), buf: R.getDrawingBufferSize(new S.THREE.Vector2()).toArray().join('x'),
        tex: m.textures, geo: m.geometries, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      };
    },
  };
  return `probe ok: ${gpuName} timer=${!!ext}`;
})();
