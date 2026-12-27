// SR-71 strategic reconnaissance game: photograph the three enemy bases with the sensor bay and get out.
// Same base sites as the bombing game (EnemyBases), each defended by flak and an SA-2 style SAM battery.
// - Cameras (fire key toggles them): a site is photographed when it passes inside the camera swath: half width
//   = altitude x tan 40 deg (about 20 km at FL800), the higher the wider. Below 10,000 ft nothing is usable.
// - SAMs: a battery fires when the jet is within 45 km and below its ceiling. The missile is fast (Mach 3.5) but
//   cannot climb above 24 km (~79,000 ft): above that you are untouchable; flying high AND fast is the defence,
//   as for the real aircraft. Missiles that lose closure or reach their ceiling self-destruct.
// - Score: 1000 per site (+ altitude / speed bonus), mission complete after all three -> land at a friendly base.
import * as THREE from 'three';
import { EnemyBases } from './bases.js';
import { tag, tagAt } from './tags.js';

const DEG = Math.PI / 180, FT = 3.28084, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
export const SAM = { range: 45000, ceiling: 24000, speed: 1150, burn: 22, life: 60, lethal: 90, cool: 28, turnG: 22 };

export class ReconSites extends EnemyBases {
  constructor(opts) {
    super(opts);
    this.sams = [];
    this.cameras = false;
    this.photos = 0;
    this.score = 0;
    this.done = false;
    this.frames = 0;
  }

  _buildBase(site, idx) {
    super._buildBase(site, idx);
    const b = this.bases[this.bases.length - 1];
    if (!this.world.isEarth) b.name = ['Radar sahası', 'Füze üssü', 'Liman tesisi'][idx] || b.name; // (Türkiye: practice range targets)
    b.photo = { done: false, t: 0, q: 0 };
    b.sam = { cool: rnd(4, 10) };
  }

  reset() {
    super.reset?.();
    for (const b of this.bases) { b.photo = { done: false, t: 0, q: 0 }; b.sam = { cool: rnd(4, 10) }; }
    for (const m of this.sams) m.dead = true;
    this.sams = [];
    this.photos = 0;
    this.score = 0;
    this.done = false;
  }

  get left() { return this.bases.filter((b) => !b.photo.done).length; }

  toggleCameras() {
    this.cameras = !this.cameras;
    return this.cameras ? 'Keşif kameraları AÇIK — hedefleri kamera şeridine al' : 'Keşif kameraları KAPALI';
  }

  // camera swath half width (m) at height h above the target
  swath(h) { return h < 3000 ? 0 : clamp(h * Math.tan(40 * DEG), 2000, 22000); }

  update(dt, ctx) {
    super.update(dt, ctx);
    const C = this.combat, me = C.me;
    if (!C.active) return;
    const flying = ctx.flying && !ctx.paused && me.alive;
    // ---- photography ----
    if (flying && this.cameras) {
      this.frames += dt;
      for (const b of this.bases) {
        if (b.photo.done) continue;
        const h = me.pos.y - b.y, d = Math.hypot(me.pos.x - b.x, me.pos.z - b.z), sw = this.swath(h);
        if (d < sw) {
          b.photo.t += dt;
          if (b.photo.t > 1.5) {
            b.photo.done = true;
            this.photos++;
            const mach = me.vel.length() / 300;
            const bonus = Math.round(clamp((h * FT - 40000) / 40000, 0, 1) * 300 + clamp((mach - 1.5) / 1.7, 0, 1) * 300);
            this.score += 1000 + bonus;
            C._push(`FOTOĞRAF ALINDI: ${b.name} · ${(h * FT / 1000).toFixed(0)}.000 ft · +${1000 + bonus}`, 'info');
            if (!this.left) { this.done = true; C._push('GÖREV TAMAM — tüm hedefler fotoğraflandı. Üsse dön ve in.', 'info'); }
          }
        } else b.photo.t = Math.max(0, b.photo.t - dt);
      }
    }
    // ---- SAM batteries ----
    if (flying && C.airborne) {
      for (const b of this.bases) {
        const s = b.sam;
        if ((s.cool -= dt) > 0) continue;
        const d = Math.hypot(me.pos.x - b.x, me.pos.z - b.z);
        if (d > SAM.range || me.pos.y > SAM.ceiling + 4000 || C.fm.gearPos > 0.5) continue; // (wheels down: on the way in to the own runway, they let it land)
        if (this.sams.some((m) => m.base === b && !m.dead)) continue;
        s.cool = SAM.cool * rnd(0.8, 1.2);
        const p = new THREE.Vector3(b.x + rnd(-150, 150), b.y + 4, b.z + rnd(-150, 150));
        this.sams.push({ base: b, pos: p, vel: new THREE.Vector3(0, 60, 0), t: 0, dead: false, closing: 0, lost: 0 });
        C._push(`SAM ATILDI — ${b.name}! ${me.pos.y * FT < 75000 ? 'Tırman ve hızlan' : 'İrtifan güvende'}`, 'warn');
        C.sound.say?.('missile', 2);
        C._beep?.(900, 0.12, 3);
      }
    }
    // ---- missiles ----
    const tmp = new THREE.Vector3(), los = new THREE.Vector3();
    for (const m of this.sams) {
      if (m.dead) continue;
      m.t += dt;
      const sp = m.vel.length();
      const boost = m.t < SAM.burn;
      // guidance: lead pursuit with a turn-rate limit; the climb stops at the ceiling
      los.copy(me.pos).sub(m.pos);
      const dist = los.length();
      const tgo = dist / Math.max(400, sp);
      tmp.copy(me.pos).addScaledVector(me.vel, tgo * 0.9).sub(m.pos).normalize();
      if (m.pos.y > SAM.ceiling) tmp.y = Math.min(tmp.y, -0.05);
      const want = tmp.multiplyScalar(boost ? Math.min(SAM.speed, sp + 70 * dt * 10) : sp * (1 - 0.012 * dt * 10));
      const turn = (SAM.turnG * G * dt) / Math.max(sp, 1);
      const cur = m.vel.clone().normalize(), dir = want.clone().normalize();
      const ang = cur.angleTo(dir);
      const nd = ang > turn ? cur.lerp(dir, turn / ang).normalize() : dir;
      m.vel.copy(nd.multiplyScalar(want.length()));
      m.vel.y -= (boost ? 0 : G) * dt;
      m.pos.addScaledVector(m.vel, dt);
      // closing / ceiling / life
      const close = -los.normalize().dot(tmp.copy(m.vel).sub(me.vel));
      m.lost = close > -50 ? m.lost + dt : 0;
      const atCeil = m.pos.y > SAM.ceiling && me.pos.y > SAM.ceiling + 300;
      if (atCeil || m.lost > 4 || m.t > SAM.life || m.pos.y < (this.world.terrainHeight?.(m.pos.x, m.pos.z) ?? 0)) {
        m.dead = true;
        this._burst(m.pos, false);
        if (atCeil) C._push('SAM irtifana ulaşamadı — kendini imha etti', 'info');
        else if (m.lost > 4) C._push('SAM atlatıldı', 'info');
        continue;
      }
      if (dist < SAM.lethal) {
        m.dead = true;
        this._burst(m.pos, true);
        C._damage(me, 45 * (1 - dist / SAM.lethal) + 30, { name: 'SAM' }, 'flak');
        continue;
      }
      // trail: white smoke + motor glow
      if (boost) C.hot.spawn(m.pos.x, m.pos.y, m.pos.z, 0, 0, 0, 0.08, 3.5, 5, 1, [9, 6, 3], [3, 1, 0.2]);
      C.smoke.spawn(m.pos.x, m.pos.y, m.pos.z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), boost ? rnd(14, 22) : 6, 4, boost ? 14 : 8, 0.55, [0.85, 0.85, 0.85], [0.95, 0.95, 0.95], 0.2, 0.15);
    }
    this.sams = this.sams.filter((m) => !m.dead);
  }

  _burst(p, near) {
    const C = this.combat;
    for (let i = 0; i < 10; i++) C.smoke.spawn(p.x + rnd(-8, 8), p.y + rnd(-8, 8), p.z + rnd(-8, 8), rnd(-4, 4), rnd(-3, 3), rnd(-4, 4), rnd(8, 14), 8, 28, 0.7, [0.06, 0.06, 0.06], [0.25, 0.25, 0.25], 0.8, 0.3);
    C.hot.spawn(p.x, p.y, p.z, 0, 0, 0, 0.2, 14, 22, 1, [10, 6, 2], [3, 1, 0.2]);
    if (near && C.sound.ctx) C.sound.burst(0.7, 140, 0.5);
  }

  // HUD overlay: target markers with photo state, camera swath status, incoming SAMs
  draw(proj, W, H, u, font, shadowed) {
    const C = this.combat, g = C.g, me = C.me, c = new THREE.Vector3(), rows = [];
    const CYAN = '#7fe8ff', RED = '#ff5040', DONE = 'rgba(240,240,240,0.5)';
    for (const b of this.bases) {
      c.set(b.x, b.y + 10, b.z);
      const d = Math.hypot(me.pos.x - b.x, me.pos.z - b.z), s = proj(c), done = b.photo.done;
      const inSwath = !done && d < this.swath(me.pos.y - b.y);
      const col = done ? DONE : inSwath ? '#5dff7a' : CYAN;
      const on = !s.behind && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
      shadowed(() => {
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.6 * u;
        if (!on) {
          if (done) return;
          let ax = s.cx, ay = -s.cy;
          if (s.behind && Math.hypot(ax, ay) < 1e-3) ay = 1;
          const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.42, x = W / 2 + Math.cos(a) * R, y = H / 2 + Math.sin(a) * R;
          g.save(); g.translate(x, y); g.rotate(a);
          g.beginPath(); g.moveTo(11 * u, 0); g.lineTo(-6 * u, -7 * u); g.lineTo(-3 * u, 0); g.lineTo(-6 * u, 7 * u); g.closePath(); g.fill();
          g.restore();
          font(11); g.textAlign = 'center'; g.textBaseline = 'middle';
          tagAt(g, rows, `${b.name} ${(d / 1000).toFixed(0)} km`, x, y, a, u);
          return;
        }
        const r = 10 * u;
        g.strokeRect(s.x - r, s.y - r, 2 * r, 2 * r);
        if (done) { g.beginPath(); g.moveTo(s.x - r, s.y); g.lineTo(s.x - 2 * u, s.y + r - 2 * u); g.lineTo(s.x + r, s.y - r); g.stroke(); }
        font(12); g.textAlign = 'center'; g.textBaseline = 'top';
        tag(g, rows, `${b.name} · ${done ? 'FOTOĞRAFLANDI' : inSwath ? (this.cameras ? 'ÇEKİLİYOR…' : 'KAMERA KAPALI!') : (d / 1000).toFixed(1) + ' km'}`, s.x, s.y + 14 * u, u, true);
      });
    }
    for (const m of this.sams) {
      const s = proj(m.pos);
      if (s.behind) continue;
      shadowed(() => {
        g.strokeStyle = RED; g.lineWidth = 1.8 * u;
        g.beginPath(); g.moveTo(s.x, s.y - 9 * u); g.lineTo(s.x + 8 * u, s.y + 6 * u); g.lineTo(s.x - 8 * u, s.y + 6 * u); g.closePath(); g.stroke();
        font(11); g.fillStyle = RED; g.textAlign = 'center'; g.textBaseline = 'top';
        g.fillText(`SAM ${(m.pos.distanceTo(me.pos) / 1000).toFixed(1)} km`, s.x, s.y + 9 * u);
      });
    }
    // camera status
    shadowed(() => {
      font(13); g.textAlign = 'center'; g.textBaseline = 'top';
      const sw = this.swath(me.pos.y);
      g.fillStyle = this.cameras ? '#5dff7a' : 'rgba(240,240,240,0.7)';
      g.fillText(this.cameras ? `KAMERA AÇIK · şerit ±${(sw / 1000).toFixed(0)} km` : 'KAMERA KAPALI (ateş tuşu: aç)', W / 2, H * 0.12);
      if (this.sams.length) { g.fillStyle = RED; g.fillText(`SAM UYARISI · ${this.sams.length} füze`, W / 2, H * 0.12 + 18 * u); }
    });
  }
}
