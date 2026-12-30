// Real-GPU frame profiler: launches Chrome/Edge with the hardware GPU (ANGLE D3D11, vsync + frame-rate limit off so
// the fps shows true headroom), loads a page, injects tools/perfprobe.js and samples each scenario.
// Usage: node tools/gpuperf.js "<page?query>" <scenarios.json> [loadWaitMs=20000] [W=1920] [H=1080]
//   scenarios.json: [{ "name": "runway", "js": "<run before sampling>", "settle": 3000, "sample": 6000, "shot": "out.png" }]
// Env: VSYNC=1 keeps vsync (60 Hz cap), HEADFUL=1 opens a real window instead of headless, MINFREE=1500 stops when less memory (MB) is left.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), killTree = require('./killtree.js');
const root = process.env.ROOT ? path.resolve(process.env.ROOT) : path.join(__dirname, '..'); // ROOT=dist/T-Flight/app tests the packaged game
const [page, scFile, wait = 20000, W = 1920, H = 1080] = process.argv.slice(2);
if (!page || !scFile) { console.log('usage: node tools/gpuperf.js "<page?query>" <scenarios.json> [waitMs] [W] [H]'); process.exit(1); }
const scenarios = JSON.parse(fs.readFileSync(scFile, 'utf8'));
const probe = fs.readFileSync(path.join(__dirname, 'perfprobe.js'), 'utf8');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  if (req.method === 'PUT') { // a page script may store a result: await fetch('/_dbg/out/name.bin', { method: 'PUT', body }) (this computer, this folder only)
    const f = /^\/_dbg\/out\/([\w-][\w.-]*)$/.exec(req.url); if (!f || !/^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress)) return res.writeHead(403).end();
    fs.mkdirSync(path.join(root, '_dbg/out'), { recursive: true }); return void req.pipe(fs.createWriteStream(path.join(root, '_dbg/out', f[1]))).on('finish', () => res.writeHead(200).end());
  }
  const file = path.join(process.env.SCENERY && req.url.startsWith('/scenery/') ? path.resolve(process.env.SCENERY) : root, decodeURIComponent(req.url.split('?')[0])); // SCENERY=<folder>: regions from there (ROOT = the installed game has none of its own)
  fs.readFile(file, (err, data) => {
    if (err) { if (process.env.ROOT) console.log('404 ' + req.url); return res.writeHead(404).end(); }
    for (const [f, a, b] of JSON.parse(process.env.SUBST || '[]')) if (file.replace(/\\/g, '/').endsWith(f)) { const t = data.toString('utf8'); if (!t.includes(a)) console.log('SUBST: not found in ' + f); data = Buffer.from(t.replace(a, b)); } // SUBST='[["file.js","old","new"]]': served with a change, the file itself stays
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(0, async () => {
  const port = server.address().port, dbg = 9300 + (process.pid % 500);
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  const userDir = path.join(require('os').tmpdir(), 'tcdp-' + process.pid);
  const flags = ['--use-angle=d3d11', '--enable-gpu', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${dbg}`, `--user-data-dir=${userDir}`, `--window-size=${W},${H}`];
  if (!process.env.HEADFUL) flags.unshift('--headless=new');
  else flags.push('--window-position=0,0');
  if (!process.env.VSYNC) flags.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
  if (process.env.CHROMELOG) flags.push('--enable-logging=stderr', '--log-level=0'); // GPU process messages (context loss reasons)
  const proc = spawn(chrome, [...flags, 'about:blank']);
  if (process.env.CHROMELOG) proc.stderr.on('data', (d) => fs.appendFileSync(process.env.CHROMELOG, d));
  // the page can need as much memory as the game itself: it is stopped before the user's own programs run short (MINFREE in MB, 0 = off)
  const spare = +(process.env.MINFREE ?? 1500); let least = Infinity, watch = null;
  if (spare) {
    watch = spawn('powershell', ['-NoProfile', '-Command', 'while(1){[int]((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory/1024); Start-Sleep 2}']);
    watch.stdout.on('data', (d) => { const n = parseInt(String(d).trim().split(/\s+/).pop()); if (!(n >= 0)) return; least = Math.min(least, n); if (n < spare) { console.log(`LOW MEMORY: only ${n} MB left, stopped`); done(3); } });
  }
  let ended = false;
  const done = (code) => {
    if (ended) return; ended = true; watch?.kill(); if (least < Infinity) console.log(`memory left at the tightest moment: ${least} MB`);
    killTree(proc);
    server.close();
    // Chrome keeps the profile locked for a moment after the kill: retry the removal (left-over tcdp-* dirs filled the disk once)
    let n = 0;
    const rm = () => { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} if (fs.existsSync(userDir) && ++n < 8) setTimeout(rm, 1000); else process.exit(code); };
    setTimeout(rm, 1200);
  };
  process.on('SIGTERM', () => done(1)); process.on('SIGINT', () => done(1));
  if (process.env.MAXSEC) setTimeout(() => { console.log('TIMEOUT (MAXSEC)'); done(2); }, +process.env.MAXSEC * 1000);
  setTimeout(() => { console.log('TIMEOUT'); done(1); }, +wait + 120000 + scenarios.length * 60000);
  let targets;
  for (let i = 0; i < 60 && !targets; i++) {
    await new Promise((r) => setTimeout(r, 500));
    targets = await new Promise((r) => http.get(`http://127.0.0.1:${dbg}/json`, (res) => { let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => { try { r(JSON.parse(s)); } catch { r(null); } }); }).on('error', () => r(null)));
  }
  const t = targets?.find((x) => x.type === 'page');
  if (!t) { console.log('no page target'); return done(1); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  let trace = [], traceDone = null; // { ..., "trace": "out.json" }: a Chrome trace of the sample (all processes; chrome://tracing)
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) console.log('eval error:', r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r?.result?.value; };
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || d.error); pending.delete(d.id); }
    if (d.method === 'Tracing.dataCollected') trace.push(...d.params.value);
    if (d.method === 'Tracing.tracingComplete') traceDone?.();
    if (d.method === 'Runtime.consoleAPICalled' && process.env.LOG) console.log('console:', d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') console.log('exception:', d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
  };
  ws.onopen = async () => {
    await send('Runtime.enable');
    await send('Page.enable');
    if (process.env.INJECT) await send('Page.addScriptToEvaluateOnNewDocument', { source: fs.readFileSync(process.env.INJECT, 'utf8') });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.bringToFront');
    if (!process.env.HEADFUL) await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://localhost:${port}/${page}` });
    const t0 = Date.now();
    while (Date.now() - t0 < +wait && !(await ev('!!(window.sim && window.sim.world && document.getElementById("loading")?.classList.contains("hidden"))'))) await new Promise((r) => setTimeout(r, 500));
    console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await new Promise((r) => setTimeout(r, 2000));
    console.log(await ev(probe));
    for (const s of scenarios) {
      if (s.js || s.file) await ev(s.file ? fs.readFileSync(s.file, 'utf8') : s.js);
      await new Promise((r) => setTimeout(r, s.settle ?? 3000));
      if (s.profile) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 200 }); await send('Profiler.start'); }
      if (s.trace) { trace = []; await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordUntilFull', includedCategories: s.cats || ['toplevel', 'gpu', 'cc', 'viz', 'blink', 'v8', 'devtools.timeline', 'disabled-by-default-gpu.service', 'benchmark', 'ipc', 'mojom', 'base'] } }); }
      await ev('__perf.start()');
      await new Promise((r) => setTimeout(r, s.sample ?? 6000));
      if (s.profile) {
        const { profile } = await send('Profiler.stop');
        if (s.raw) fs.writeFileSync(s.raw, JSON.stringify(profile)); // for a top-down tree
        const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
        const dt = profile.timeDeltas, smp = profile.samples;
        for (let i = 0; i < smp.length; i++) { const n = byId.get(smp[i]); const cf = n.callFrame; const k = `${cf.functionName || '(anon)'} ${cf.url.split('/').slice(-2).join('/')}:${cf.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); }
        const tot = [...self.values()].reduce((a, b) => a + b, 0);
        console.log('PROFILE top self time (% of sampled):');
        for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, +s.profile || 30)) console.log(`  ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`);
        if (s.callers) {
          // inclusive time of each listed function + its callers
          const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
          const fname = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
          for (const want of s.callers) {
            const inc = new Map(); let total = 0;
            for (let i = 0; i < smp.length; i++) {
              let id = smp[i], hit = null;
              while (id) { const n = byId.get(id); if (n.callFrame.functionName === want) { hit = n; break; } id = parent.get(id); }
              if (!hit) continue;
              total += dt[i] || 0;
              let up = parent.get(hit.id), chain = [];
              for (let d = 0; up && d < 3; d++) { chain.push(fname(byId.get(up))); up = parent.get(up); }
              const k = chain.join(' < '); inc.set(k, (inc.get(k) || 0) + (dt[i] || 0));
            }
            console.log(`  INCL ${want}: ${(100 * total / tot).toFixed(1)}%`);
            for (const [k, v] of [...inc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`     ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`);
          }
        }
      }
      if (s.trace) { await new Promise((r) => { traceDone = r; send('Tracing.end'); }); fs.writeFileSync(s.trace, JSON.stringify({ traceEvents: trace })); console.log('trace:', s.trace, trace.length); }
      const res = await ev('JSON.stringify(__perf.stop())');
      console.log(`RESULT ${s.name} ${res}`);
      if (s.shot) {
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(s.shot, Buffer.from(shot.data, 'base64'));
        console.log('screenshot:', s.shot);
      }
    }
    done(0);
  };
});
