// Menu showroom models: loads the simulator with each aircraft, bakes its exterior exactly as the game shows it (pose of
// all moving parts, gear down, materials) into one small glb per aircraft: assets/ui/show/<id>.glb.
//   node tools/showbake.mjs a320 b737 ...        (military ids load f22.html)
// Frame: right +x, up +y, nose -z, ground contact y = 0, centred in x/z. Material names are kept (airline liveries,
// sim/aircraft/liveries.js, swap the textures at runtime). Decode needs MeshoptDecoder.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import killTree from './killtree.js'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), req = createRequire(path.join(root, 'tools/gltf/x.js'));
const imp = (n) => import(pathToFileURL(req.resolve(n)).href);
const { Document, NodeIO } = await imp('@gltf-transform/core'), { ALL_EXTENSIONS } = await imp('@gltf-transform/extensions'), F = await imp('@gltf-transform/functions'), { MeshoptEncoder, MeshoptSimplifier } = await imp('meshoptimizer'), sharp = req('sharp');
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const MIL = new Set(['f22', 'f15', 'f16', 'f14', 'f18', 'a10', 'mig29', 'su35', 'b2', 'f117', 'sr71', 'a400', 'c17']), ids = process.argv.slice(2);
// FLY=1: the same in the air (gear up) for other players in multiplayer: assets/ui/fly/<id>.glb, lighter, origin = the aircraft's own origin
const FLY = !!process.env.FLY, OUT = FLY ? 'assets/ui/fly' : 'assets/ui/show', TRI = FLY ? 70000 : 220000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
let onPost = null;
const server = http.createServer((q, res) => {
  if (q.method === 'POST') { const b = []; q.on('data', (d) => b.push(d)).on('end', () => { res.end('ok'); onPost?.(q.url, Buffer.concat(b)); }); return; }
  fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, d) => { if (e) return res.writeHead(404).end(); res.writeHead(200, { 'Content-Type': types[path.extname(q.url.split('?')[0])] || 'application/octet-stream' }); res.end(d); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port, dbg = 9850 + (process.pid % 100), dir = path.join(os.tmpdir(), 'tcdp-' + process.pid);
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const proc = spawn(chrome, ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-renderer-backgrounding', `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--window-size=640,360', 'about:blank']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGE = async (ID) => {
  const t0 = performance.now(), S = () => window.sim;
  while ((!S() || !document.getElementById('loading').classList.contains('hidden')) && performance.now() - t0 < 150000) await new Promise((r) => setTimeout(r, 300));
  const { THREE, renderer, ac, mc } = S();
  if (S().aircraft && S().aircraft !== ID) return { error: 'loaded ' + S().aircraft };
  ac.setInterior?.(false); mc?.setInterior?.(false);
  if (FLYING) { S().setView?.('chase'); const F = S().fm; F.controls.gear = 0; F.controls.flaps = 0; if (S().advance) { document.getElementById('btn-fly')?.click(); await new Promise((r) => setTimeout(r, 1500)); if (F.gearPos > 0.5) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' })); } for (let i = 0; i < 60 && F.gearPos > 0.01; i++) await new Promise((r) => setTimeout(r, 500)); console.log('gear', F.gearPos); }
  await new Promise((r) => setTimeout(r, 2500));
  const top = ac.root; top.updateMatrixWorld(true);
  const inv = top.matrixWorld.clone().invert(), mats = [], mi = new Map(), blobs = [], groups = new Map();
  const seen = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  const tex = (t) => {
    if (!t) return null;
    const im = t.image, w = Math.min(2048, im?.width || 1024), h = Math.min(2048, im?.height || 1024), rt = new THREE.WebGLRenderTarget(w, h);
    const m = new THREE.ShaderMaterial({ uniforms: { t: { value: t }, s: { value: t.colorSpace === THREE.SRGBColorSpace ? 1 : 0 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy*2.0,0.0,1.0);}', fragmentShader: 'uniform sampler2D t;uniform float s;varying vec2 v;void main(){vec4 c=texture2D(t,v);if(s>0.5)c.rgb=mix(c.rgb*12.92,1.055*pow(max(c.rgb,vec3(0.0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c.rgb));gl_FragColor=c;}', depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const sc = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); q.frustumCulled = false; sc.add(q);
    const tm = renderer.toneMapping, old = renderer.getRenderTarget(); renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rt); renderer.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1));
    const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    renderer.setRenderTarget(old); renderer.toneMapping = tm; rt.dispose(); m.dispose();
    blobs.push(px); return { w, h, b: blobs.length - 1 };
  };
  const ti = new Map(), texOf = (t) => { if (!t) return null; if (!ti.has(t)) ti.set(t, tex(t)); return ti.get(t); };
  const list = [];
  for (const r of [ac.root, ...(mc?.root && !ac.root.getObjectById(mc.root.id) ? [mc.root] : [])]) r.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry?.attributes.position && seen(o)) list.push(o); });
  for (const o of list) {
    const G = o.geometry, ms = [].concat(o.material), gs = Array.isArray(o.material) && G.groups.length ? G.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const gr of gs) {
      const m = ms[gr.materialIndex || 0];
      if (!m || !m.visible || m.blending === THREE.AdditiveBlending || m.isShaderMaterial || m.isMeshBasicMaterial || (m.transparent && m.opacity < 0.04) || (m.name === 'prop' && m.transparent) || /disc|blur|glow|shadow|flame|haze|vapou?r/i.test((m.name || '') + '|' + (o.name || ''))) continue;
      if (!mi.has(m)) {
        mi.set(m, mats.length);
        mats.push({ name: m.userData.paintKind != null ? 'paintan225-' + m.userData.paintKind : m.name || '', color: m.color ? m.color.toArray() : [1, 1, 1], opacity: m.transparent ? m.opacity : 1, blend: !!m.transparent, alphaTest: m.alphaTest || 0, rough: m.roughness ?? 0.6, metal: m.metalness ?? 0, ds: m.side === THREE.DoubleSide, vc: !!m.vertexColors, map: texOf(m.map), normal: texOf(m.normalMap), ns: m.normalScale?.x ?? 1 });
      }
      const k = mi.get(m); if (!groups.has(k)) groups.set(k, { p: [], n: [], u: [], c: [], i: [], l: [] });
      const D = groups.get(k), A = G.attributes, idx = G.index, end = Math.min(gr.start + gr.count, idx ? idx.count : A.position.count, G.drawRange.start + G.drawRange.count);
      const M = inv.clone().multiply(o.matrixWorld), N = new THREE.Matrix3().getNormalMatrix(M), flip = M.determinant() < 0, v = new THREE.Vector3(), nn = new THREE.Vector3(), uv = new THREE.Vector2(), re = new Map();
      const tm = m.map && (m.map.matrixAutoUpdate && m.map.updateMatrix(), m.map.matrix), ch = m.map?.channel ? A['uv' + m.map.channel] : A.uv;
      const V = (j) => {
        let q = re.get(j); if (q !== undefined) return q; q = D.p.length / 3; re.set(j, q);
        v.fromBufferAttribute(A.position, j);
        if (A.normal) nn.fromBufferAttribute(A.normal, j); else nn.set(0, 1, 0);
        if (o.isSkinnedMesh && !o.skeleton.bones.length) { const b = new THREE.Matrix4().fromArray(o.skeleton.boneMatrices, A.skinIndex.getX(j) * 16); v.applyMatrix4(b); nn.transformDirection(b); } // (sim/f22/fgrig.js)
        else if (o.isSkinnedMesh) { const e = v.clone().addScaledVector(nn, 0.01); o.applyBoneTransform(j, v); o.applyBoneTransform(j, e); nn.copy(e).sub(v); }
        v.applyMatrix4(M); nn.applyMatrix3(N).normalize(); D.p.push(v.x, v.y, v.z); D.n.push(nn.x, nn.y, nn.z);
        if (ch) { uv.fromBufferAttribute(ch, j); if (tm) uv.applyMatrix3(tm); } else uv.set(0, 0); D.u.push(uv.x, uv.y);
        if (mats[k].name.startsWith('paintan225')) D.l.push(A.position.getX(j), A.position.getY(j), A.position.getZ(j), A.aWin ? A.aWin.getX(j) : 0, A.normal.getX(j), A.normal.getY(j), A.normal.getZ(j), 0); // An-225: its paint is a shader in model space
        if (m.vertexColors && A.color) D.c.push(A.color.getX(j), A.color.getY(j), A.color.getZ(j), 1); else D.c.push(1, 1, 1, 1);
        return q;
      };
      for (let t = gr.start; t + 2 < end; t += 3) { const a = idx ? idx.getX(t) : t, b = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2; if (o.isSkinnedMesh && !o.skeleton.bones.length) { const B = o.skeleton.boneMatrices, q = A.skinIndex.getX(a) * 16; if (!B[q] && !B[q + 1] && !B[q + 2]) continue; } const x = V(a), y = V(b), z = V(c); flip ? D.i.push(x, z, y) : D.i.push(x, y, z); }
    }
  }
  const geo = []; for (const [k, D] of groups) { if (!D.i.length) continue; const at = (a) => (blobs.push(new Uint8Array(a.buffer)), blobs.length - 1); geo.push({ m: k, p: at(new Float32Array(D.p)), n: at(new Float32Array(D.n)), u: at(new Float32Array(D.u)), c: mats[k].vc ? at(new Float32Array(D.c)) : null, l: D.l.length ? at(new Float32Array(D.l)) : null, i: at(new Uint32Array(D.i)) }); }
  const head = new TextEncoder().encode(JSON.stringify({ mats, geo, sizes: blobs.map((b) => b.byteLength) }));
  await fetch('/__bake/' + ID, { method: 'POST', body: new Blob([new Uint32Array([head.length]), head, ...blobs]) });
  return { gear: S().fm.gearPos, y: [S().fm.pos[1] | 0], meshes: list.length, mats: mats.length, tris: [...groups.values()].reduce((s, d) => s + d.i.length / 3, 0) | 0, s: ((performance.now() - t0) / 1000) | 0 };
};

async function pack(id, buf) {
  const hl = buf.readUInt32LE(0), H = JSON.parse(buf.subarray(4, 4 + hl)); let o = 4 + hl; const B = H.sizes.map((s) => { const b = Uint8Array.from(buf.subarray(o, o + s)); o += s; return b; });
  const doc = new Document(), bf = doc.createBuffer(), sc = doc.createScene(), box = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
  for (const g of H.geo) { const p = new Float32Array(B[g.p].buffer); for (let i = 0; i < p.length; i++) { const a = i % 3; if (p[i] < box[0][a]) box[0][a] = p[i]; if (p[i] > box[1][a]) box[1][a] = p[i]; } }
  const off = FLY ? [0, 0, 0] : [-(box[0][0] + box[1][0]) / 2, -box[0][1], -(box[0][2] + box[1][2]) / 2], tx = new Map();
  const T = async (t, nm) => { if (!t) return null; if (!tx.has(t.b)) { let im = sharp(B[t.b], { raw: { width: t.w, height: t.h, channels: 4 } }); if (FLY) im = im.resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }); const st = await im.webp({ quality: 84, alphaQuality: 90 }).toBuffer(); tx.set(t.b, doc.createTexture(nm).setImage(st).setMimeType('image/webp')); } return tx.get(t.b); };
  doc.createExtension(ALL_EXTENSIONS.find((E) => E.EXTENSION_NAME === 'EXT_texture_webp')).setRequired(true);
  for (const g of H.geo) {
    const m = H.mats[g.m], p = new Float32Array(B[g.p].buffer); for (let i = 0; i < p.length; i++) p[i] += off[i % 3];
    const M = doc.createMaterial(m.name).setBaseColorFactor([...m.color, m.opacity]).setRoughnessFactor(m.rough).setMetallicFactor(m.metal).setDoubleSided(m.ds);
    if (m.map) M.setBaseColorTexture(await T(m.map, m.name)); if (m.normal) M.setNormalTexture(await T(m.normal, m.name + '_n')).setNormalScale(m.ns);
    if (m.blend) M.setAlphaMode('BLEND'); else if (m.alphaTest) M.setAlphaMode('MASK').setAlphaCutoff(m.alphaTest);
    const acc = (a, t) => doc.createAccessor().setBuffer(bf).setType(t).setArray(a), P = doc.createPrimitive().setMaterial(M).setIndices(acc(new Uint32Array(B[g.i].buffer), 'SCALAR')).setAttribute('POSITION', acc(p, 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(B[g.n].buffer), 'VEC3'));
    if (m.map || m.normal) P.setAttribute('TEXCOORD_0', acc(new Float32Array(B[g.u].buffer), 'VEC2')); if (g.l != null) { const a = new Float32Array(B[g.l].buffer), n = a.length / 8, x = new Float32Array(n * 4), y = new Float32Array(n * 3); for (let i = 0; i < n; i++) { x.set(a.subarray(i * 8, i * 8 + 4), i * 4); y.set(a.subarray(i * 8 + 4, i * 8 + 7), i * 3); } P.setAttribute('_LP', acc(x, 'VEC4')).setAttribute('_LN', acc(y, 'VEC3')); }
    if (g.c != null) P.setAttribute('COLOR_0', acc(new Float32Array(B[g.c].buffer), 'VEC4'));
    sc.addChild(doc.createNode(m.name).setMesh(doc.createMesh(m.name).addPrimitive(P)));
  }
  const tris = H.geo.reduce((s, g) => s + H.sizes[g.i] / 12, 0);
  await doc.transform(F.weld(), ...(tris > TRI ? [F.simplify({ simplifier: MeshoptSimplifier, ratio: TRI / tris, error: FLY ? 0.002 : 0.0008 })] : []), F.meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(path.join(root, OUT), { recursive: true });
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }), out = path.join(root, `${OUT}/${id}.glb`);
  await io.write(out, doc);
  console.log(id, 'size', box[1].map((v, i) => (v - box[0][i]).toFixed(1)).join('x'), 'm', (fs.statSync(out).size / 1e6).toFixed(2), 'MB');
}
let ws, n = 0; const P = new Map();
const send = (method, params = {}) => new Promise((r) => { const i = ++n; P.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(400); try { t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (P.has(d.id)) { P.get(d.id)(d.result || d.error); P.delete(d.id); } };
  await send('Page.enable'); await send('Runtime.enable');
  for (const id of ids) {
    let got = null; onPost = (u, b) => { if (u.startsWith('/__bake/')) got = b; }; // (the page also posts its Discord status)
    const u = MIL.has(id) ? `f22.html?ac=${id}&start=${FLY ? 'air' : 'runway'}&world=island&q=low&quality=low&nowarm=1` : `flight.html?aircraft=${id}&world=island&quality=low&nowarm=1&livery=default${FLY ? '&start=cruise&auto=1' : ''}`;
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/${u}` }); await wait(1500);
    const r = await send('Runtime.evaluate', { expression: `(${String(PAGE).replaceAll('FLYING', String(FLY))})(${JSON.stringify(id)})`, awaitPromise: true, returnByValue: true });
    console.log(id, JSON.stringify(r.exceptionDetails ? (r.exceptionDetails.exception?.description || r.exceptionDetails) : r.result?.value ?? r).slice(0, 300));
    for (let i = 0; i < 20 && !got && r.result?.value?.meshes; i++) await wait(200);
    if (got) try { await pack(id, got); } catch (e) { console.log('FAILED', id, e.stack.slice(0, 400)); } else console.log('FAILED', id);
  }
} finally { try { await send('Browser.close'); } catch { /* closed */ } killTree(proc); server.close(); await wait(2500); (() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* the browser may still hold a file */ } })(); process.exit(0); }
