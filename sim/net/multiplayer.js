// Multiplayer client, used by flight.html (room 'civil') and f22.html (room 'mil'). Server: tools/mp/server.mjs.
// The chosen room lives in sessionStorage 'tflight.mp' (set by the main menu, survives the page reloads of an aircraft
// change), the pilot's name in localStorage 'tflight.nick'. Positions travel as lat / lon (each player's scene has its own
// origin); x / z on the Tenby islands.
//   ?mp=civil|mil  ?mpserver=ws://127.0.0.1:41036/ws   (tests)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLivery, liveryList } from '../aircraft/liveries.js';
import { paintSkin } from '../f22/skins.js';

// the same machine by name and by address: a browser that has visited raincloud.com.tr turns every name below it into https (HSTS), so the name then fails
const SERVERS = ['ws://web.raincloud.com.tr:40036/ws', 'ws://77.90.14.102:40036/ws'], VERSION = 1, SEND_MS = 66;
let srv = 0;
export const ROOM_NAME = { civil: 'Sivil', mil: 'Askeri' };
const AC_LABEL = { a320: 'A320', a380: 'A380', b737: '737-800', b744: '747-400', b779: '777-9', b77f: '777F', concorde: 'Concorde', c172: 'Cessna 172', c402: 'Cessna 402', sf50: 'Vision Jet', g120tp: 'G 120TP', lj35: 'Learjet 35', an225: 'An-225', sr22: 'SR22', pa18: 'Super Cub', b58: 'Baron 58', b350: 'King Air', g115: 'G 115', cap10: 'CAP 10', ea300: 'Extra 300', f22: 'F-22', f15: 'F-15', f16: 'F-16', f14: 'F-14', f18: 'F/A-18', a10: 'A-10', mig29: 'MiG-29', su35: 'Su-35', b2: 'B-2', f117: 'F-117', sr71: 'SR-71', a400: 'A400M', c17: 'C-17' };
const HOW = { ir: 'KM-2', rdr: 'OM-7', gun: 'top' }; // weapon names of sim/f22/combat.js
const F_GUN = 1, F_DEAD = 2, F_PAUSED = 4, F_GROUND = 8, F_AB = 16, F_GEAR = 32;

const Q = new URLSearchParams(location.search);
const get = (st, k) => { try { return st.getItem(k); } catch { return null; } };
export const serverUrl = () => Q.get('mpserver') || get(localStorage, 'tflight.mpserver') || SERVERS[srv];
export function mpMode() { const m = Q.get('mp') || get(sessionStorage, 'tflight.mp'); return m === 'civil' || m === 'mil' ? m : ''; }
export function setMpMode(m) { try { m ? sessionStorage.setItem('tflight.mp', m) : sessionStorage.removeItem('tflight.mp'); } catch { /* storage blocked */ } }
export const nick = () => get(localStorage, 'tflight.nick') || '';
export const setNick = (s) => { try { localStorage.setItem('tflight.nick', s); } catch { /* storage blocked */ } };
export async function roomCounts() { // null = server not reachable
  for (let i = 0; i < SERVERS.length; i++) {
    try { const r = await fetch(serverUrl().replace(/^ws/, 'http').replace(/\/ws$/, '/'), { signal: AbortSignal.timeout(5000) }); if (r.ok) return await r.json(); } catch { /* try the other address */ }
    srv = (srv + 1) % SERVERS.length;
  }
  return null;
}

// ---------- aircraft of the other players (geometry shared, materials per player) ----------
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), files = new Map();
// one mesh per material (some aircraft have 170 small parts); the An-225 paint needs its own vertex data: left alone
function merged(scene) {
  const by = new Map(), out = new THREE.Group(); scene.updateMatrixWorld(true);
  scene.traverse((m) => { if (m.isMesh) { if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(m); } });
  for (const [mat, L] of by) {
    const names = ['position', 'normal', 'uv', 'color'].filter((k) => L.some((m) => m.geometry.attributes[k]));
    const gs = L.map((m) => {
      const g = new THREE.BufferGeometry(), n = m.geometry.attributes.position.count; g.setIndex(m.geometry.index || [...Array(n).keys()]);
      for (const k of names) {
        const a = m.geometry.attributes[k], z = k === 'uv' ? 2 : k === 'color' ? 4 : 3, f = new Float32Array(n * z).fill(k === 'color' ? 1 : 0);
        if (a) for (let i = 0; i < n; i++) for (let c = 0; c < Math.min(z, a.itemSize); c++) f[i * z + c] = a.getComponent(i, c);
        g.setAttribute(k, new THREE.BufferAttribute(f, z));
      }
      if (g.index.array.constructor !== Uint32Array) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
      return g.applyMatrix4(m.matrixWorld);
    });
    const x = new THREE.Mesh(gs.length > 1 ? mergeGeometries(gs) : gs[0], mat); x.name = L[0].name; out.add(x);
  }
  return out;
}
const glb = (dir, id) => {
  const k = `${dir}/${id}`;
  if (!files.has(k)) files.set(k, loader.loadAsync(new URL(`../../assets/ui/${k}.glb`, import.meta.url).href).then((g) => (id === 'an225' ? g.scene : merged(g.scene))));
  return files.get(k);
};
async function model(dir, room, ac, skin, renderer) {
  const src = await glb(dir, ac), o = src.clone(true), mats = new Map();
  o.traverse((m) => {
    if (!m.isMesh) return;
    if (!mats.has(m.material)) { const c = m.material.clone(); if (c.map) c.map.anisotropy = 4; mats.set(m.material, c); }
    m.material = mats.get(m.material); m.castShadow = !m.material.transparent;
  });
  if (ac === 'an225') (await import('../aircraft/an225/An225Aircraft.js')).paintShowroom(o, renderer);
  if (liveryList(ac).length) await applyLivery(o, ac, skin, renderer).catch(() => applyLivery(o, ac, 'default', renderer));
  if (room === 'mil') paintSkin(o, ac, skin, dir !== 'show');
  return o;
}
function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
let dot = null;

class Remote {
  constructor(mp, p) {
    Object.assign(this, { mp, id: p.id, name: p.name, ac: p.ac, skin: p.skin, w: p.w, k: p.k || 0, d: p.d || 0 });
    this.root = new THREE.Group(); this.root.visible = false; this.shown = false;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.acc = new THREE.Vector3(); this.q = new THREE.Quaternion();
    this.err = new THREE.Vector3(); this.p0 = new THREE.Vector3(); this.q0 = new THREE.Quaternion(); this.spinAx = new THREE.Vector3(); this.spin = 0;
    this.last = null; this.off = null; this.flags = 0; this.h = 2; this.gun = 0;
    // body used by the combat module (same shape as its AI aircraft)
    this.b = { name: p.name, remote: this, root: this.root, glows: [], pos: this.pos, vel: this.vel, up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1), hp: 100, alive: false, dead: false, gone: false, ab: 0.3, cm: 30, missiles: 0, spin: 0, deadT: 0, lastHitBy: null };
    this.el = document.createElement('div'); this.el.className = 'mp-tag'; this.el.hidden = true; mp.tags.append(this.el);
    this._load();
  }
  async _load() {
    const mp = this.mp, put = (o) => { if (this.gone) return; this.root.add(o); return o; };
    try {
      const u = await model('fly', mp.room, this.ac, this.skin, mp.renderer), bu = new THREE.Box3().setFromObject(u); // (measured before it joins the moving group)
      this.midZ = (bu.min.z + bu.max.z) / 2; this.up = put(u); // gear up, origin = the aircraft's own origin
    } catch { /* not baked for this aircraft: the menu model is used in the air too */ }
    try {
      const o = await model('show', mp.room, this.ac, this.skin, mp.renderer), g = new THREE.Group(); g.add(o);
      const bs = new THREE.Box3().setFromObject(o);
      o.position.z = this.midZ || 0; // (the menu model is centred)
      this.down = put(g); this.box = bs;
      const x = bs.max.x, y = (bs.min.y + bs.max.y) * 0.35, R = [[-x, 0xff2a1a], [x, 0x20ff50]];
      dot ||= dotTex();
      this.lamps = R.map(([px, color]) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, transparent: true, depthWrite: false, sizeAttenuation: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(0.006); s.position.set(px, 0, bs.max.z * 0.2); s.userData.y = y; this.root.add(s); return s; });
    } catch (e) { console.warn('multiplayer model', this.ac, e); }
    if (this.gone) this.dispose();
  }
  // a state from the network
  state(ts, s) {
    const now = performance.now(), { mp } = this, [x, z] = mp.fromNet(s[0], s[1]);
    if (this.last && ts <= this.last.ts && ts > this.last.ts - 5000) return; // out of order
    const old = this.shown ? (this._predict(now), this.p0.clone().add(this.err)) : null; // where it is on screen right now
    const clk = mp.clock; // server time - local time; both sides use the server's clock, so the delay on the way is made up for
    if (clk !== null && Math.abs(now + clk - ts) < 5000) this.off = -clk;
    else if (this.off === null || !this.last || Math.abs(now - ts - this.off) > 4000) this.off = now - ts;
    else this.off = Math.min(this.off + 0.2, now - ts); // the fastest delivery seen = the clock difference; creeps up slowly
    const q = new THREE.Quaternion(s[3], s[4], s[5], s[6]).normalize(), v = new THREE.Vector3(s[7], s[8], s[9]), L = this.last;
    if (L) {
      const dt = (ts - L.ts) / 1000;
      if (dt > 0.02 && dt < 0.6) {
        this.acc.lerp(v.clone().sub(L.v).divideScalar(dt).clampLength(0, 120), 0.5);
        const d = q.clone().multiply(L.q.clone().invert()); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
        const a = 2 * Math.acos(Math.min(1, d.w)), n = Math.hypot(d.x, d.y, d.z);
        this.spin = n > 1e-6 ? Math.min(6, a / dt) : 0; if (n > 1e-6) this.spinAx.set(d.x, d.y, d.z).divideScalar(n);
      } else { this.acc.set(0, 0, 0); this.spin = 0; }
    }
    this.last = { ts, q, v, p: new THREE.Vector3(x, s[2], z) };
    this.h = s[10]; this.flags = s[11]; this.vel.copy(v);
    this._predict(now);
    if (old && old.distanceTo(this.p0) < 400 && !this.b.dead) this.err.copy(old).sub(this.p0); else { this.err.set(0, 0, 0); this.q.copy(this.q0); }
    this.shown = true;
  }
  _predict(now) {
    const L = this.last, t = Math.max(0, Math.min(1.2, (now - this.off - L.ts) / 1000)), still = this.flags & F_PAUSED ? 0 : 1, ta = Math.min(t, 0.5);
    this.p0.copy(L.p).addScaledVector(L.v, t * still).addScaledVector(this.acc, 0.5 * ta * ta * still);
    this.q0.setFromAxisAngle(this.spinAx, this.spin * Math.min(t, 0.35) * still).multiply(L.q);
    if (this.flags & F_GROUND) { // stand on this player's own ground (terrain detail differs a little); decks are left alone
      const g = this.mp.world.groundAt(this.p0.x, this.p0.z)?.height ?? 0; if (Math.abs(g + this.h - this.p0.y) < 3) this.p0.y = g + this.h;
    }
  }
  update(dt) {
    if (!this.shown) return;
    const now = performance.now(), b = this.b, dead = !!(this.flags & F_DEAD), stale = now - this.off - this.last.ts > 12000;
    if (this.mp.combat && (dead || b.dead)) { // shot down: the combat module lets the wreck fall; back when its pilot flies again
      if (!b.dead && b.alive) this.die(null);
      if (b.dead && (dead || now - this.deadAt < 1500)) { this.root.visible = !b.gone; return; }
      if (dead) { this.root.visible = false; return; }
    }
    this._predict(now);
    this.err.multiplyScalar(Math.exp(-5 * dt));
    this.pos.copy(this.p0).add(this.err); this.q.slerp(this.q0, 1 - Math.exp(-14 * dt));
    if (b.dead || b.gone) Object.assign(b, { dead: false, gone: false, hp: 100 });
    b.alive = !dead && !stale; b.ab = this.flags & F_AB ? 1 : 0.3;
    b.up.set(0, 1, 0).applyQuaternion(this.q); b.fwd.set(0, 0, -1).applyQuaternion(this.q);
    this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); this.root.visible = !stale;
    if (!this.root.parent) this.mp.scene.add(this.root);
    const gear = this.down && (!!(this.flags & F_GEAR) || !this.up); // (until the wheels-down model is there: the other one)
    if (this.up) this.up.visible = !gear; if (this.down) { this.down.visible = gear; this.down.position.y = -this.h; }
    if (this.lamps) { const near = this.pos.distanceTo(this.mp.camera.position); for (const l of this.lamps) l.position.y = l.userData.y - this.h, l.visible = near < 25000 && (this.mp.world.isNight || near > 1500); }
  }
  die(by) { const b = this.b; if (b.dead) return; Object.assign(b, { alive: false, dead: true, gone: false, deadT: 0, spin: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2), lastHitBy: by }); b.vel.copy(this.vel); this.deadAt = performance.now(); }
  dispose() {
    this.gone = true; this.el.remove(); this.root.removeFromParent(); this.b.alive = false; this.b.gone = true;
    this.root.traverse((m) => { if (m.isMesh) m.material.dispose(); });
  }
}

// ---------- client ----------
export class Multiplayer {
  // self() -> { pos, q, vel, h, onGround, crashed, paused, gear (0..1), ab (0..1) }
  // env = { get() -> { time, clouds, … }, set(e) }: time of day and weather, the same for the whole room
  constructor({ room, scene, camera, renderer, world, ac, skin, self, combat = null, env = null }) {
    Object.assign(this, { room, scene, camera, renderer, world, ac, skin, self, combat, env });
    this.remotes = new Map(); this.id = 0; this.name = nick(); this.status = 'off'; this.k = 0; this.d = 0; this.clock = null; this.pings = []; this.retry = 2000; this.spawnAt = 0; this.hitBy = null; this.wasDead = false;
    const el = (id) => { const e = document.createElement('div'); e.id = id; document.body.append(e); return e; };
    this.tags = el('mp-tags'); this.bar = el('mp-bar');
    this.bar.innerHTML = '<button></button><div class="mp-list" hidden></div><div class="mp-news"></div>';
    this.bar.firstChild.onclick = () => { this.list.hidden = !this.list.hidden; this._ui(); };
    this.list = this.bar.children[1]; this.news = this.bar.children[2];
    if (combat) combat.net = this;
    addEventListener('pagehide', () => this.ws?.close());
    this._ui();
  }
  toNet(x, z) { return this.world.geo ? this.world.geo.toLatLon(x, z) : [x, z]; }
  fromNet(a, b) { return this.world.geo ? this.world.geo.toXZ(a, b) : [a, b]; }

  // first call = the flight has begun: connect
  start() { if (this.status !== 'off') return; this.spawnAt = performance.now(); this.status = 'wait'; this._ui(); this._again = setTimeout(() => this._connect(), 1500); /* (the first seconds of a flight are busy) */ this._timer = setInterval(() => this._send(), SEND_MS); }
  stop() {
    clearInterval(this._timer); clearTimeout(this._again); clearInterval(this._ping); this.status = 'off'; const w = this.ws; this.ws = null; w?.close(); this._clear();
    if (this.combat) this.combat.net = null; this.tags.remove(); this.bar.remove();
  }
  _clear() { for (const r of this.remotes.values()) r.dispose(); this.remotes.clear(); }
  _connect() {
    this.status = 'wait'; this._ui();
    let ws; try { ws = new WebSocket(serverUrl()); } catch { return this._lost('Sunucu adresi hatalı', 0); }
    this.ws = ws; let why = '', retry = true, up = false;
    const tm = setTimeout(() => ws.readyState !== 1 && ws.close(), 25000);
    this.pings = []; clearInterval(this._ping);
    const ping = () => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', c: performance.now() }));
    this._ping = setInterval(() => { if (this.pings.length < 6 || (this.nPing = (this.nPing || 0) + 1) % 8 === 0) ping(); }, 400);
    ws.onopen = () => { up = true; ws.send(JSON.stringify({ t: 'join', v: VERSION, room: this.room, name: nick() || 'Pilot', ac: this.ac, skin: this.skin, w: this.world.geo ? 'earth' : 'island', env: this.env?.get() })); };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'no') { why = { full: 'Oda dolu (10/10), sıra bekleniyor', version: 'Oyunun sürümü eski, güncelle', aircraft: 'Bu uçak bu odada kullanılamaz' }[m.why] || 'Bağlantı reddedildi'; retry = m.why === 'full'; return; }
      this._msg(m);
    };
    ws.onclose = () => { clearTimeout(tm); if (this.ws !== ws) return; this.ws = null; this._clear(); if (!up) { srv = (srv + 1) % SERVERS.length; if (srv === 1) return this._lost('Sunucuya bağlanılıyor', 300); } this._lost(why || 'Sunucuya bağlanılamıyor, yeniden deneniyor', retry ? (why ? 10000 : this.retry) : 0); };
  }
  _lost(text, ms) { this.status = 'lost'; this.why = text; this._ui(); if (ms) { this.retry = Math.min(15000, this.retry * 1.6); this._again = setTimeout(() => this._connect(), ms); } }
  _msg(m) {
    if (m.t === 'pong') { // clock: the fastest of the last answers is the most exact one
      const n = performance.now(), rtt = n - m.c; this.pings.push([rtt, m.s + rtt / 2 - n]); if (this.pings.length > 20) this.pings.shift();
      const b = this.pings.reduce((a, x) => (x[0] < a[0] ? x : a)); this.rtt = b[0]; if (this.pings.length >= 3) this.clock = b[1]; return;
    }
    if (m.t === 'hi') {
      this.id = m.id; this.name = m.name; this.status = 'on'; this.retry = 2000; this.k = this.d = 0; this._clear(); this._setEnv(m.env, '');
      for (const p of m.players) { this._add(p); if (p.s && this._same(p)) this.remotes.get(p.id).state(p.ts, p.s); }
      this._ui();
    } else if (m.t === 'in') { this._add(m.p); this._say(`${m.p.name} katıldı`); }
    else if (m.t === 'out') { const r = this.remotes.get(m.id); if (r) { this._say(`${r.name} ayrıldı`); r.dispose(); this.remotes.delete(m.id); this._ui(); } }
    else if (m.t === 's') { for (const [id, ts, s] of m.p) this.remotes.get(id)?.state(ts, s); }
    else if (m.t === 'env') this._setEnv(m.env, this.remotes.get(m.from)?.name);
    else if (m.t === 'e') this._event(m);
  }
  _setEnv(e, by) {
    if (!this.env) return;
    const same = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
    if (e && !same(e, this.env.get())) {
      this.env.set(e);
      const h = Math.floor(e.time) % 24, t = `${String(h).padStart(2, '0')}:${String(Math.round((e.time % 1) * 60)).padStart(2, '0')}`, c = { clear: 'açık', few: 'az bulutlu', scattered: 'parçalı bulutlu', broken: 'çok bulutlu', overcast: 'kapalı' }[e.clouds];
      this._say(`${by ? `${by} değiştirdi` : 'Odanın saati ve havası'}: ${t}, ${c}`);
    }
    this.envSent = this.envSeen = JSON.stringify(this.env.get());
  }
  // this player moved a slider in the menu: tell the room once it has come to rest
  _watchEnv(now) {
    if (!this.env || this.status !== 'on' || now - (this.envT || 0) < 500) return;
    this.envT = now; const e = this.env.get(), s = JSON.stringify(e);
    if (s !== this.envSent && s === this.envSeen) { this._tx({ t: 'env', env: e }); this.envSent = s; }
    this.envSeen = s;
  }
  _same(p) { return (p.w === 'earth') === !!this.world.geo; }
  _add(p) { this.remotes.get(p.id)?.dispose(); this.remotes.set(p.id, new Remote(this, p)); this._ui(); }
  _event(m) {
    const r = this.remotes.get(m.from), C = this.combat;
    if (m.k === 'die') {
      const by = m.by === this.id ? 'Sen' : this.remotes.get(m.by)?.name, killer = this.remotes.get(m.by);
      if (m.from === this.id) [this.k, this.d] = m.kd; else if (r) { [r.k, r.d] = m.kd; r.die(killer?.b || null); }
      if (m.bk) { if (m.by === this.id) { [this.k, this.d] = m.bk; } else if (killer) [killer.k, killer.d] = m.bk; }
      if (C && r) { if (m.by === this.id) { C.kills++; C.killT = 2; } C._push(by ? `${by} → ${r.name}` : `${r.name} düştü`, m.by === this.id ? 'kill' : 'info'); if (C.lock === r.b) C.lock = null; if (C.seeker === r.b) C.seeker = null; }
      this._ui(); return;
    }
    if (!C || !r?.shown) return;
    if (m.k === 'm') C.netMissile(r.b, m.w, m.to === this.id ? C.me : this.remotes.get(m.to)?.b || null);
    else if (m.k === 'cm') C.netFlare(r.b);
    else if (m.k === 'hit') {
      if (this.self().onGround || performance.now() - this.spawnAt < 8000) return; // no shooting on the ground or right after a start
      this.hitBy = { id: m.from, t: performance.now() }; C._damage(C.me, m.dmg, r.b, HOW[m.how]);
    }
  }
  _tx(o) { if (this.status === 'on' && this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  _send() {
    if (this.status !== 'on') return;
    const now = performance.now(), hidden = document.hidden, s = this.self();
    if (hidden || s.paused) { if (now - (this.sentAt || 0) < 900) return; }
    this.sentAt = now;
    const [a, b] = this.toNet(s.pos[0], s.pos[2]), v = s.paused || hidden || s.crashed ? [0, 0, 0] : s.vel.map((x) => x * (this.rate ?? 1)), f = (x, n) => +(+x || 0).toFixed(n);
    const fl = (this.combat?.gunFiring ? F_GUN : 0) | (s.crashed ? F_DEAD : 0) | (s.paused || hidden ? F_PAUSED : 0) | (s.onGround ? F_GROUND : 0) | (s.ab > 0.1 ? F_AB : 0) | (s.gear > 0.3 ? F_GEAR : 0);
    this._tx({ t: 's', ts: Math.round(now + (this.clock || 0)), s: [f(a, 7), f(b, 7), f(s.pos[1], 2), f(s.q[0], 4), f(s.q[1], 4), f(s.q[2], 4), f(s.q[3], 4), f(v[0], 2), f(v[1], 2), f(v[2], 2), f(s.h, 2), fl] });
  }
  // ---- called by the combat module: what this player does
  missile(W, target) { this._tx({ t: 'e', k: 'm', w: W, to: target?.remote?.id || 0 }); }
  flare() { this._tx({ t: 'e', k: 'cm' }); }
  hit(b, dmg, how) { const r = b.remote, k = Object.keys(HOW).find((x) => HOW[x] === how) || 'gun'; const q = (this.out ||= new Map()), o = q.get(r.id); if (o && k === 'gun') { o.dmg += dmg; return; } q.set(r.id, { dmg, how: k }); }

  update(dt) {
    const now = performance.now(), C = this.combat;
    this._watchEnv(now);
    // below 10 fps the flight runs slower than the clock: the speed sent to the others is scaled to match
    this.sumD = (this.sumD || 0) + dt; this.rate0 ||= now;
    if (now - this.rate0 > 700) { this.rate = Math.min(1, (this.sumD * 1000) / (now - this.rate0)); if (this.rate > 0.93) this.rate = 1; this.sumD = 0; this.rate0 = now; }
    const me = this.self();
    if (this.out?.size && now - (this.outT || 0) > 100) { this.outT = now; for (const [to, o] of this.out) this._tx({ t: 'e', k: 'hit', to, dmg: Math.min(200, o.dmg), how: o.how }); this.out.clear(); }
    if (me.crashed && !this.wasDead) this._tx({ t: 'e', k: 'die', to: this.hitBy && now - this.hitBy.t < 25000 ? this.hitBy.id : 0 });
    if (!me.crashed && this.wasDead) { this.spawnAt = now; this.hitBy = null; }
    this.wasDead = me.crashed;
    for (const r of this.remotes.values()) {
      r.update(dt);
      if (C && r.shown) { if (!C.bandits.includes(r.b) && !r.b.gone) C.bandits.push(r.b); if (r.flags & F_GUN && r.b.alive) C.netGun(r.b, dt); }
    }
    if (C) C.bandits = C.bandits.filter((b) => !b.remote || !b.remote.gone);
  }
  // name tags; call after the camera has moved
  draw(show = true) {
    this.tags.hidden = !show; this.bar.classList.toggle('off', !show);
    if (!show) return;
    const W = innerWidth, H = innerHeight, v = (this._v ||= new THREE.Vector3()), brackets = this.combat && this.combat.order.includes('ir');
    this.camera.updateMatrixWorld();
    for (const r of this.remotes.values()) {
      const d = r.shown && r.root.visible && !(r.flags & F_DEAD) ? r.pos.distanceTo(this.camera.position) : 1e9;
      let on = d < 40000 && !brackets; // (the F-22 display draws its own brackets with names)
      if (on) { v.copy(r.pos); v.y += (r.box ? r.box.max.y : 4) * 0.8; v.project(this.camera); on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; }
      r.el.hidden = !on; if (!on) continue;
      const t = `${r.name} · ${AC_LABEL[r.ac] || r.ac}${d > 400 ? ` · ${(d / 1000).toFixed(1)} km` : ''}`;
      if (r.txt !== t) r.el.textContent = r.txt = t;
      r.el.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2 * W).toFixed(1)}px, ${((1 - v.y) / 2 * H - 8).toFixed(1)}px)`;
    }
  }
  // for the map (sim/ui/map.js traffic entries)
  mapList() { return [...this.remotes.values()].filter((r) => r.shown && r.root.visible).map((r) => ({ pos: r.pos, yaw: Math.atan2(r.b.fwd.x, -r.b.fwd.z), call: r.name, player: true })); }

  _say(t) { const e = document.createElement('div'); e.textContent = t; this.news.append(e); setTimeout(() => e.remove(), 5000); this._ui(); }
  _ui() {
    const n = this.remotes.size + 1, b = this.bar.firstChild;
    b.textContent = this.status === 'on' ? `${ROOM_NAME[this.room]} · ${n}/10` : this.status === 'lost' ? this.why : 'Bağlanıyor…';
    b.className = this.status; b.title = 'Oyuncu listesi';
    if (this.list.hidden) return;
    const row = (name, ac, k, d, w) => { const e = document.createElement('div'); for (const t of [name, (AC_LABEL[ac] || ac) + (w ? '' : ` · ${this.world.geo ? 'Tenby' : 'Türkiye'}`), ...(this.room === 'mil' ? [`${k} / ${d}`] : [])]) { const s = document.createElement('span'); s.textContent = t; e.append(s); } return e; };
    this.list.replaceChildren(row(this.name || nick() || 'Pilot', this.ac, this.k, this.d, true), ...[...this.remotes.values()].map((r) => row(r.name, r.ac, r.k, r.d, this._same(r))));
  }
}
