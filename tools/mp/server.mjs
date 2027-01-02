// T-Flight multiplayer server: two rooms (civil / mil), 10 players each. Stock Node 18, no packages.
//   node tools/mp/server.mjs [port]          http GET /  -> {"civil":2,"mil":0,"max":10}      ws path /ws
// Messages (JSON): client join {t:'join',v,room,name,ac,skin,w} | state {t:'s',ts,s:[a,b,alt,qx,qy,qz,qw,vx,vy,vz,h,flags]}
//   (earth: a,b = lat,lon; island: x,z) | event {t:'e',k,...}. Events: m (missile), cm (flare), hit (damage to one player), die.
import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs';
import { attachWS } from './ws.mjs';
import { web } from './web.mjs';

const PORT = +(process.argv[2] || process.env.PORT || 40036), MAX = 10, V = 1, HZ = 15;
const AC = {
  mil: new Set(['f22', 'f15', 'f16', 'f14', 'f18', 'a10', 'mig29', 'su35', 'b2', 'f117', 'sr71', 'a400', 'c17']),
};
const allowed = (room, ac) => (room === 'mil' ? AC.mil.has(ac) : typeof ac === 'string' && /^[a-z0-9]{2,12}$/.test(ac) && !AC.mil.has(ac)); // civil: everything that is not military
const rooms = { civil: new Map(), mil: new Map() };
let nextId = 1;
const num = (x, lim) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= lim;
// time of day and weather are shared by the room: set by the first player, changed by anyone; forgotten when the room empties
const ENV = { civil: { time: 24, cloudBase: 4000, visibility: 80000, windDir: 360, windKt: 35, turbulence: 10 }, mil: { time: 24, wind: 35 } };
const env = { civil: null, mil: null }, CLOUDS = ['clear', 'few', 'scattered', 'broken', 'overcast'];
const cleanEnv = (room, e) => {
  if (!e || typeof e !== 'object' || !CLOUDS.includes(e.clouds) || (room === 'mil' && e.clouds === 'overcast')) return null;
  const o = { clouds: e.clouds };
  for (const [k, max] of Object.entries(ENV[room])) { if (!num(e[k], max) || e[k] < 0) return null; o[k] = e[k]; }
  return o;
};
const LIM = [1e6, 1e6, 60000, 1.01, 1.01, 1.01, 1.01, 2000, 2000, 2000, 50, 255];
const cleanName = (s) => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const slug = (s) => String(s ?? '').replace(/[^\w.\-]/g, '').slice(0, 40);
const pub = (p) => ({ id: p.id, name: p.name, ac: p.ac, skin: p.skin, w: p.w, k: p.k, d: p.d });
const count = () => ({ civil: rooms.civil.size, mil: rooms.mil.size, max: MAX });

const server = http.createServer((req, res) => web(req, res, count));
server.headersTimeout = 10000; server.requestTimeout = 10000;
const cast = (R, o, but) => { const s = JSON.stringify(o); for (const q of R.values()) if (q !== but) q.sock.send(s); };

const perIp = new Map(), socks = new Set();
attachWS(server, '/ws', (sock) => {
  const n = (perIp.get(sock.ip) || 0) + 1;
  let p = null, R = null, bucket = 60, last = Date.now();
  sock.seen = last; socks.add(sock); perIp.set(sock.ip, n);
  sock.onclose = () => {
    socks.delete(sock);
    const k = perIp.get(sock.ip) - 1; k ? perIp.set(sock.ip, k) : perIp.delete(sock.ip);
    if (p && R.delete(p.id)) { if (!R.size) env[p.room] = null; cast(R, { t: 'out', id: p.id }); console.log(`- ${p.room} (${R.size})`); }
  };
  if (n > 60) return sock.close();
  sock.onmessage = (str) => {
    const now = Date.now();
    bucket = Math.min(120, bucket + (now - last) * 0.06); last = sock.seen = now; // 60 messages/s
    if (--bucket < 0) return bucket < -200 ? sock.close() : undefined;
    let m; try { m = JSON.parse(str); } catch { return sock.close(); }
    if (!m || typeof m !== 'object') return sock.close();
    if (m.t === 'ping') return sock.send(JSON.stringify({ t: 'pong', c: num(m.c, 1e13) ? m.c : 0, s: now }));
    if (!p) {
      if (m.t !== 'join') return;
      const no = (why) => { sock.send(JSON.stringify({ t: 'no', why })); sock.close(); };
      if (m.v !== V) return no('version');
      if (!Object.hasOwn(rooms, m.room) || !allowed(m.room, m.ac)) return no('aircraft');
      R = rooms[m.room];
      if (R.size >= MAX) return no('full');
      let name = cleanName(m.name) || 'Pilot'; const base = name.slice(0, 13);
      for (let i = 2; [...R.values()].some((q) => q.name === name); i++) name = `${base} ${i}`;
      p = { id: nextId++, sock, room: m.room, name, ac: m.ac, skin: slug(m.skin), w: m.w === 'island' ? 'island' : 'earth', s: null, ts: 0, fresh: false, k: 0, d: 0 };
      if (!R.size) env[p.room] = cleanEnv(p.room, m.env); else env[p.room] ||= cleanEnv(p.room, m.env);
      sock.send(JSON.stringify({ t: 'hi', id: p.id, name, max: MAX, env: env[p.room], players: [...R.values()].map((q) => ({ ...pub(q), s: q.s, ts: q.ts })) }));
      cast(R, { t: 'in', p: pub(p) });
      R.set(p.id, p); console.log(`+ ${p.room} (${R.size}) ${p.ac}`);
      return;
    }
    if (m.t === 's') {
      if (!Array.isArray(m.s) || m.s.length !== LIM.length || !m.s.every((x, i) => num(x, LIM[i])) || !num(m.ts, 1e13)) return;
      p.s = m.s; p.ts = m.ts; p.fresh = true;
    } else if (m.t === 'env') {
      const e = cleanEnv(p.room, m.env); if (!e || now - (p.envAt || 0) < 300) return;
      p.envAt = now; env[p.room] = e; cast(R, { t: 'env', from: p.id, env: e }, p);
    } else if (m.t === 'e') {
      if (m.k === 'cm') return cast(R, { t: 'e', k: 'cm', from: p.id }, p);
      if (p.room !== 'mil') return;
      if (m.k === 'm') {
        if (m.w !== 'ir' && m.w !== 'rdr') return;
        return cast(R, { t: 'e', k: 'm', from: p.id, w: m.w, to: Number.isInteger(m.to) ? m.to : 0 }, p);
      }
      const to = R.get(m.to);
      if (m.k === 'hit') {
        if (!to || to === p || !num(m.dmg, 200) || m.dmg <= 0) return;
        const how = m.how === 'ir' || m.how === 'rdr' ? m.how : 'gun';
        return to.sock.send(JSON.stringify({ t: 'e', k: 'hit', from: p.id, dmg: Math.round(m.dmg), how }));
      }
      if (m.k === 'die') { // reported by the one shot down
        if (now - (p.died || 0) < 3000) return;
        p.died = now; p.d++; if (to && to !== p) to.k++;
        cast(R, { t: 'e', k: 'die', from: p.id, by: to && to !== p ? to.id : 0, kd: [p.k, p.d], bk: to ? [to.k, to.d] : null });
      }
    }
  };
});

setInterval(() => {
  for (const R of Object.values(rooms)) {
    const list = [...R.values()].filter((p) => p.fresh); if (!list.length) continue;
    for (const p of list) p.fresh = false;
    for (const q of R.values()) {
      const l = list.filter((p) => p !== q && p.w === q.w); // (another world: listed, not drawn)
      if (l.length && q.sock.socket.writableLength < 262144) q.sock.send(JSON.stringify({ t: 's', p: l.map((p) => [p.id, p.ts, p.s]) }));
    }
  }
}, 1000 / HZ);
setInterval(() => { const now = Date.now(); for (const s of socks) if (now - s.seen > 60000) s.close(); }, 5000);
// The same port also speaks https: browsers try it first, and names under a domain with HSTS open no other way. The first byte
// of a connection tells which it is (0x16 = TLS). Certificate in TLS_DIR (deploy.sh makes one); without it: plain http only.
const DIR = process.env.TLS_DIR || '/etc/tflight-tls'; let secure = null;
try {
  secure = https.createServer({ key: fs.readFileSync(DIR + '/key.pem'), cert: fs.readFileSync(DIR + '/cert.pem') }, (q, r) => server.emit('request', q, r)).on('upgrade', (...a) => server.emit('upgrade', ...a)).on('tlsClientError', (e, s) => s.destroy());
  secure.emit('listening'); // (it never listens itself: this starts its header and idle time limits)
} catch (e) { console.log('no https: ' + e.code); }
if (secure) {
  const plain = server.listeners('connection'); server.removeAllListeners('connection');
  server.on('connection', (s) => {
    const drop = () => s.destroy(), late = setTimeout(drop, 20e3); s.on('error', drop);
    s.once('data', (b) => { clearTimeout(late); s.pause(); s.off('error', drop); s.unshift(b); if (b[0] === 0x16) secure.emit('connection', s); else for (const f of plain) f.call(server, s); process.nextTick(() => s.resume()); }); s.once('close', () => clearTimeout(late));
  });
}
server.listen(PORT, () => console.log(`T-Flight multiplayer: port ${server.address().port}${secure ? ' (http + https)' : ''}`));
