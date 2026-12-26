// Discord "Oynuyor": every 15 s tells the local server (serve.js / T-Flight.exe) the aircraft and the region; the server
// passes it to the Discord program on this computer. Off: settings (localStorage tflight.discord = '0').
const on = () => { try { return localStorage.getItem('tflight.discord') !== '0'; } catch { return true; } };
const hidden = (id) => document.getElementById(id)?.classList.contains('hidden') ?? true;
const inMenu = () => !hidden('home') || !hidden('flightcfg') || !hidden('menu') || !hidden('loading');

export function activity(sim = window.sim) {
  if (!sim?.fm || inMenu()) return { details: 'Menüde', state: '' };
  const name = document.title.split('—')[1]?.trim() || 'Uçuşta';
  const w = sim.world, a = w.nearestAirport?.(sim.fm.pos[0], sim.fm.pos[2])?.airport;
  const region = w.isEarth ? a?.city || a?.name : 'Tenby Takımadaları';
  return { details: `Uçak: ${name}`, state: region ? `Bölge: ${region}` : '' };
}

let last = '', sentAt = 0, dead = false;
async function tick() {
  if (dead) return;
  const body = JSON.stringify(on() ? activity() : { off: true });
  if (body === last && Date.now() - sentAt < 45000) return; // the server drops the status after 150 s of silence
  if (body === '{"off":true}' && last === body) return;
  try {
    const r = await fetch('/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (!r.ok || !(await r.json()).on) { dead = true; return; } // other server, or no Discord application id set
    last = body; sentAt = Date.now();
  } catch { dead = true; }
}
if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
  setTimeout(tick, 3000);
  setInterval(tick, 5000);
  addEventListener('pagehide', () => { if (!dead) navigator.sendBeacon('/presence', '{"off":true}'); });
}
