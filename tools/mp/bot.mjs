// Simulated players for tests: node tools/mp/bot.mjs <ws url> <room> <seconds> <ac:skin:right:up:ahead[:gun|missile|die]> ...
// Each bot copies the first real player's flight, offset in that player's frame (metres).
const [url, room, secs, ...defs] = process.argv.slice(2);
const rot = (q, v) => { const [x, y, z, w] = q, t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]; return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]]; };
const T0 = performance.now();
for (const [i, d] of defs.entries()) {
  const [ac, skin, r, u, a, act] = d.split(':'), ws = new WebSocket(url), name = ['Ali', 'Ece', 'Can', 'Mert'][i % 4], bots = new Set(['Ali', 'Ece', 'Can', 'Mert']); let lead = 0, L = null, at = 0, dead = false, acted = false, hp = 100; let best = 1e9, clock = 0; const names = new Map();
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', v: 1, room, name, ac, skin, w: 'earth', env: { time: 18.5, clouds: 'few', cloudBase: 1200, visibility: 40000, windDir: 90, windKt: 8, turbulence: 0, wind: 8 } }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'pong') { const n = performance.now(); if (n - m.c < best) { best = n - m.c; clock = m.s + best / 2 - n; } return; }
    if (m.t === 'env') console.log(name, 'env', JSON.stringify(m.env)); if (m.t === 'hi') for (const p of m.players) names.set(p.id, p.name); if (m.t === 'in') names.set(m.p.id, m.p.name); if (m.t === 'no') console.log(name, 'refused', m.why);
    if (m.t === 's') for (const [id, , s] of m.p) if (!bots.has(names.get(id))) { if (!L) console.log(name, 'sees', names.get(id), s.join(',')); lead = id; L = s; at = performance.now(); }
    if (m.t === 'e') { console.log(name, 'event', e.data); if (m.k === 'hit' && !dead && (hp -= m.dmg * 0.75) <= 0) { dead = true; ws.send(JSON.stringify({ t: 'e', k: 'die', to: m.from })); setTimeout(() => { dead = false; hp = 100; }, 6000); } } };
  setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', c: performance.now() })), 3000);
  setInterval(() => { if (!L || ws.readyState !== 1) return; const now = performance.now(), dt = (now - at) / 1000, q = L.slice(3, 7), o = rot(q, [+r, +u, -a]), mz = 111319.49, mx = mz * Math.cos(L[0] * Math.PI / 180), v = L.slice(7, 10);
    const s = [L[0] - (o[2] + v[2] * dt) / mz, L[1] + (o[0] + v[0] * dt) / mx, L[2] + o[1] + v[1] * dt, ...q, ...v, 3, (dead ? 2 : 0) | (act === 'gun' && now - T0 > 1000 ? 1 : 0) | (L[11] & 8 ? 40 : 0)];
    ws.send(JSON.stringify({ t: 's', ts: Math.round(now + clock), s }));
    if (act === 'missile' && !acted && !(L[11] & 8) && lead) { acted = true; setTimeout(() => { console.log(name, 'fires'); ws.send(JSON.stringify({ t: 'e', k: 'm', w: 'ir', to: lead })); setTimeout(() => ws.send(JSON.stringify({ t: 'e', k: 'hit', to: lead, dmg: 60, how: 'ir' })), 2500); }, 9000); }
  }, 66);
}
setTimeout(() => process.exit(0), secs * 1000);
