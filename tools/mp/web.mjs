// The game's website, served by the lobby server on the same port: site/ (small files, kept in memory) and the installer
// from /srv/tflight (tools/mp/upload.sh), with resume (Range) and a speed limit so that flights are not disturbed.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), DL = process.env.DL_DIR || '/srv/tflight', EXE = 'T-Flight-Setup.exe';
const RATE = +(process.env.DL_RATE || 25e6), MAX_DL = 12, CHUNK = 128 * 1024; // bytes per second, all downloads together
const TYPE = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const files = new Map(); try { for (const f of fs.readdirSync(path.join(HERE, 'site'))) if (TYPE[path.extname(f)]) files.set('/' + f, fs.readFileSync(path.join(HERE, 'site', f))); } catch { /* no website */ }
const stat = () => { try { return fs.statSync(path.join(DL, EXE)); } catch { return null; } };
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
let active = 0, due = 0;

function page(req) {
  const host = /^[a-z0-9.-]{3,60}(:\d{2,5})?$/i.test(req.headers.host || '') ? req.headers.host : '77.90.14.102:40036';
  const st = stat(); let sum = ''; try { sum = fs.readFileSync(path.join(DL, 'T-Flight-Setup.sha256'), 'utf8').trim(); } catch { /* none */ }
  const btn = st ? `<a class="btn" href="/${EXE}" download>Windows için indir</a><small>${(st.size / 2 ** 30).toFixed(1).replace('.', ',')} GB · ${st.mtime.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })}</small>`
    : '<span class="btn yok">İndirme hazırlanıyor</span><small>Biraz sonra tekrar bak</small>';
  return files.get('/index.html').toString('utf8').replace('{{HOST}}', host).replace('{{BUTTON}}', () => btn).replace('{{SUM}}', () => (st && /^[0-9a-f]{64}$/.test(sum) ? `<p><small>SHA-256: <code>${sum}</code></small></p>` : ''));
}

async function download(req, res) {
  const st = stat(); if (!st) return res.writeHead(404, HEAD).end();
  const etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`, h = { ...HEAD, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${EXE}"`, 'Accept-Ranges': 'bytes', ETag: etag, 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-cache' };
  let a = 0, b = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''), ir = req.headers['if-range'];
  if (m && (m[1] || m[2]) && (!ir || ir === etag || ir === h['Last-Modified'])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else a = Math.max(0, st.size - +m[2]);
    if (a > b) return res.writeHead(416, { ...HEAD, 'Content-Range': `bytes */${st.size}` }).end();
    code = 206; h['Content-Range'] = `bytes ${a}-${b}/${st.size}`;
  }
  h['Content-Length'] = b - a + 1;
  if (req.method === 'HEAD') return res.writeHead(code, h).end();
  if (active >= MAX_DL) return res.writeHead(503, { ...HEAD, 'Retry-After': '120', 'Content-Type': 'text/plain; charset=utf-8' }).end('Şu an çok kişi indiriyor, birkaç dakika sonra tekrar dene.');
  active++; let fd = null, gone = false; res.on('close', () => (gone = true)); res.on('error', () => (gone = true));
  try {
    fd = await fs.promises.open(path.join(DL, EXE), 'r'); res.writeHead(code, h);
    while (a <= b && !gone) {
      const now = Date.now(); due = Math.max(due, now) + (CHUNK / RATE) * 1000; if (due - now > 4) await new Promise((r) => setTimeout(r, due - now));
      const buf = Buffer.allocUnsafe(Math.min(CHUNK, b - a + 1)), { bytesRead } = await fd.read(buf, 0, buf.length, a);
      if (!bytesRead) { res.destroy(); break; } a += bytesRead;
      if (!res.write(buf.subarray(0, bytesRead))) await new Promise((r) => { const ok = () => { clearTimeout(t); res.off('drain', ok); res.off('close', ok); r(); }, t = setTimeout(() => { res.destroy(); ok(); }, 60000); res.once('drain', ok); res.once('close', ok); });
    }
    if (!gone) res.end();
  } catch (e) { console.error('download:', e.message); res.destroy(); } finally { active--; await fd?.close().catch(() => {}); }
}

export function web(req, res, counts) {
  const url = req.url.split('?')[0], json = () => { res.writeHead(200, { ...HEAD, 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(counts())); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, HEAD).end();
  if (url === '/rooms' || (url === '/' && !(req.headers.accept || '').includes('text/html'))) return json(); // (the game asks for / without text/html)
  if (url === '/' && files.has('/index.html')) { res.writeHead(200, { ...HEAD, 'Content-Type': TYPE['.html'], 'Cache-Control': 'no-cache', Vary: 'Accept' }); return res.end(req.method === 'HEAD' ? undefined : page(req)); }
  if (url === '/' + EXE) return void download(req, res);
  const f = url !== '/index.html' && files.get(url); if (!f) return res.writeHead(404, HEAD).end();
  res.writeHead(200, { ...HEAD, 'Content-Type': TYPE[path.extname(url)], 'Content-Length': f.length, 'Cache-Control': 'public, max-age=3600' }); res.end(req.method === 'HEAD' ? undefined : f);
}
