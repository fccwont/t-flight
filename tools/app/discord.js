// Discord Rich Presence over the local pipe (no dependency). One connection; the status goes away when the game stops
// reporting for 150 s or this process ends. The C# launcher has the same thing in Launcher/Discord.cs.
const net = require('net'), fs = require('fs'), path = require('path');
const cfgFile = path.join(__dirname, '..', '..', 'discord.json');
const pipeName = process.env.DISCORD_PIPE || '\\\\?\\pipe\\discord-ipc-';
let sock = null, ready = false, want = null, sent = '', lastSeen = 0, retryAt = 0, start = 0, timer = null;
const config = () => { try { return JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch { return {}; } };
const clean = (s) => { s = String(s ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 100); return s.length > 1 ? s : undefined; };
const frame = (op, o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(b.length, 4); return Buffer.concat([h, b]); };

function connect(id, n = 0) {
  if (n > 9) { sock = null; retryAt = Date.now() + 20000; return; }
  const s = net.connect(pipeName + n);
  let open = false, buf = Buffer.alloc(0);
  sock = s;
  s.on('connect', () => { open = true; s.write(frame(0, { v: 1, client_id: id })); });
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4), body = buf.subarray(8, 8 + len).toString();
      buf = buf.subarray(8 + len);
      if (op === 3) s.write(frame(4, JSON.parse(body)));
      else if (op === 2) { console.log('Discord:', body); s.destroy(); }
      else if (op === 1) { const m = JSON.parse(body); if (m.evt === 'READY') { ready = true; sent = ''; push(); } else if (m.evt === 'ERROR') console.log('Discord:', m.data?.message); }
    }
  });
  s.on('error', () => {});
  s.on('close', () => { if (sock !== s) return; ready = false; sock = null; if (open) retryAt = Date.now() + 20000; else connect(id, n + 1); });
}

function push() {
  if (!ready || !sock) return;
  const { image } = config();
  const activity = want && { details: want.details, state: want.state, timestamps: { start }, ...(image ? { assets: { large_image: image, large_text: 'T-Flight' } } : {}) };
  const key = JSON.stringify(activity);
  if (key === sent) return;
  sent = key;
  sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(Date.now()) }));
}

function tick() {
  if (want && Date.now() - lastSeen > 150000) want = null;
  const id = config().clientId;
  if (want && !sock && id && Date.now() > retryAt) connect(id);
  push();
}

// returns false when no application id is set
exports.report = (o) => {
  if (!/^\d{15,22}$/.test(config().clientId || '')) return false;
  lastSeen = Date.now();
  const w = o.off ? null : { details: clean(o.details), state: clean(o.state) };
  if (w && !want) start = Math.floor(Date.now() / 1000);
  want = w;
  if (!timer) { timer = setInterval(tick, 4000); timer.unref(); }
  tick();
  return true;
};
