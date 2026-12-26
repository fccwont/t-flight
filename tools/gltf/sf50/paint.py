# Paint + panel-line textures of the SF50 (own design: white, navy sweep, thin warm-grey pinline). Called by make_sf50.mjs.
# paint.py <workdir>: reads fus.f32 (x, Y, window distance on a (s, phi) grid), writes *_col.png / *_nrm.png
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D = sys.argv[1]
WHITE = np.array([238, 240, 241.]); NAVY = np.array([18, 33, 62.]); PIN = np.array([150, 140, 126.]); GREY = np.array([60, 62, 66.])

def cov(d, px):  # coverage of the region d < 0 with a one pixel soft edge
    return np.clip(0.5 - d / px, 0, 1)
def lay(img, col, a):
    img += (col - img) * a[..., None]
def seg(X, Y, pts, closed=False):  # distance to a polyline
    d = np.full(X.shape, 1e9, np.float32); n = len(pts)
    for i in range(n if closed else n - 1):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]; ex, ey = bx - ax, by - ay; L = ex * ex + ey * ey + 1e-12
        t = np.clip(((X - ax) * ex + (Y - ay) * ey) / L, 0, 1); d = np.minimum(d, np.hypot(X - ax - t * ex, Y - ay - t * ey))
    return d
def smoothpts(p, div=10, closed=True):
    n = len(p); o = []
    g = (lambda i: p[i % n]) if closed else (lambda i: p[max(0, min(n - 1, i))])
    for i in range(n if closed else n - 1):
        a, b, c, d = map(np.array, (g(i - 1), g(i), g(i + 1), g(i + 2)))
        for k in range(div):
            t = k / div; o.append(tuple(b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))))
    if not closed: o.append(tuple(p[-1]))
    return o
def rrect(cx, cy, hx, hy, r):
    o = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for a in range(0, 91, 18): t = np.radians(a0 + a); o.append((cx + sx * (hx - r) + r * np.cos(t), cy + sy * (hy - r) + r * np.sin(t)))
    return o
class Tex:
    def __init__(s, w, h): s.c = np.tile(WHITE, (h, w, 1)).astype(np.float32); s.h = np.zeros((h, w), np.float32)
    def line(s, d, px, w=0.0022, depth=0.0011, k=0.5): # panel gap: dark hairline + groove
        s.c *= (1 - k * cov(d - w, px))[..., None]; s.h -= depth * np.exp(-(d / (w * 1.3 + px * .6)) ** 2)
    def screws(s, X, Y, pts, px, step=0.055, r=0.0032, closed=False):
        P = np.array(pts + ([pts[0]] if closed else [])); L = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
        for l in np.arange(step / 2, L[-1], step):
            x, y = np.interp(l, L, P[:, 0]), np.interp(l, L, P[:, 1]); m = (np.abs(X - x) < .02) & (np.abs(Y - y) < .02)
            if m.any(): s.c[m] *= (1 - .22 * cov(np.hypot(X[m] - x, Y[m] - y) - r, px))[:, None]; s.h[m] -= .0004 * cov(np.hypot(X[m] - x, Y[m] - y) - r, px)
    def save(s, name, mu, mv): # mu, mv: metres per texel
        Image.fromarray(np.clip(s.c + .5, 0, 255).astype(np.uint8)).save(f'{D}/{name}_col.png')
        gu = (np.roll(s.h, -1, 1) - np.roll(s.h, 1, 1)) / (2 * mu); gv = (np.roll(s.h, -1, 0) - np.roll(s.h, 1, 0)) / (2 * mv)
        n = np.dstack([-gu, gv, np.ones_like(gu)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
        Image.fromarray(((n * .5 + .5) * 255 + .5).astype(np.uint8)).save(f'{D}/{name}_nrm.png')
def text(s, size=220):
    f = None
    for n in ('arialbi.ttf', 'arialbd.ttf', 'arial.ttf'):
        try: f = ImageFont.truetype(n, size); break
        except OSError: pass
    b = f.getbbox(s); im = Image.new('L', (b[2] + 20, b[3] + 20)); ImageDraw.Draw(im).text((10, 10), s, 255, font=f); return np.asarray(im.crop(im.getbbox()), np.float32) / 255
def stamp(img, T, X, Y, cx, cy, h, col, flip, mask):  # text of height h centred at (cx, cy); X runs aft
    w = h * T.shape[1] / T.shape[0]; u = (X - cx) / w + .5; u = 1 - u if flip else u; v = .5 - (Y - cy) / h; m = mask & (u > 0) & (u < 1) & (v > 0) & (v < 1)
    lay_ = T[(v[m] * (T.shape[0] - 1)).astype(int), (u[m] * (T.shape[1] - 1)).astype(int)]; img[m] += (col - img[m]) * lay_[:, None]

# ---------- fuselage 4096 x 2048: u = s / 9.4, v = phi / 2 pi ----------
W, H = 4096, 2048
G = np.fromfile(f'{D}/fus.f32', np.float32).reshape(512, 1024, 3)
up = lambda a: np.asarray(Image.fromarray(a).resize((W, H), Image.BICUBIC), np.float32)
X, Y, Wn = up(G[..., 0]), up(G[..., 1]), up(G[..., 2]); S = np.tile(((np.arange(W) + .5) / W * 9.4).astype(np.float32), (H, 1)); PH = np.tile(((np.arange(H) + .5) / H * 2 * np.pi)[:, None], (1, W)).astype(np.float32)
mu = 9.4 / W; per = np.hypot(np.roll(X, -1, 0) - X, np.roll(Y, -1, 0) - Y); per[-1] = per[-2]; mv = np.maximum(np.median(per, 0)[None, :], 2e-4); px = np.maximum(mu, np.minimum(mv, .004)) * 1.2
t = Tex(W, H); L, R = X < 0, X >= 0
cur = lambda p: np.interp(S, *zip(*smoothpts(p, 16, False))).astype(np.float32)
# navy sweep: starts as a point on the nose, runs under the windows and opens over the whole tail
lo = cur([(0.7, 1.262), (2.0, 1.235), (3.4, 1.17), (4.6, 1.09), (5.6, 1.07), (6.6, 1.08), (7.6, 1.1), (9.4, 1.0)])
hi = cur([(0.7, 1.264), (2.0, 1.29), (3.4, 1.33), (4.6, 1.42), (5.4, 1.56), (6.0, 1.75), (6.5, 2.1), (9.4, 2.6)])
lay(t.c, NAVY, cov(np.maximum(lo - Y, Y - hi), px) * cov(.7 - S, px))
p1 = hi + .022 + .012 * np.clip((S - 2) / 3, 0, 1); pw = .0035 + .010 * np.clip((S - 1) / 5, 0, 1)
lay(t.c, PIN, cov(np.abs(Y - p1 - pw / 2) - pw / 2, px) * cov(1.0 - S, px))
p2 = lo - .03; lay(t.c, PIN, cov(np.abs(Y - p2) - pw * .4, px) * cov(3.1 - S, px))
reg = text('TC-SF5'); stamp(t.c, reg, S, Y, 7.02, 1.36, .23, WHITE, False, L); stamp(t.c, reg, S, Y, 7.02, 1.36, .23, WHITE, True, R)
# seams
girth = (.98 * np.abs(PH - np.pi))  # any monotone measure: rings are s = const
for s0, k in ((.486, .55), (1.32, .4), (5.98, .4), (8.32, .5)):
    t.line(np.abs(S - s0), px, k=k)
for s0 in (.51, 1.295, 1.345):
    n = 40
    for i in range(n):
        ph = (i + .5) / n * 2 * np.pi; m = (np.abs(S - s0) < .012) & (np.abs(PH - ph) < .06); d = np.hypot(S[m] - s0, (PH[m] - ph) * .5); t.c[m] *= (1 - .2 * cov(d - .003, .003))[:, None]
door = smoothpts([(2.70, 2.17), (2.80, 2.215), (3.08, 2.215), (3.28, 2.14), (3.36, 1.98), (3.35, 1.80), (3.25, 1.42), (3.17, .96), (3.09, .885), (2.50, .885), (2.41, .96), (2.49, 1.42), (2.62, 1.98)], 10)
m1 = L
def side(mask, d): return np.where(mask, d, 9.)
near = (S > 2.2) & (S < 3.6)
dd = np.full(S.shape, 9., np.float32); mm = near & L; dd[mm] = seg(S[mm], Y[mm], door, True); t.line(dd, px, .003, .0018, .7)
t.line(np.where(mm & (dd < 9), np.maximum(np.abs(Y - 1.462), np.maximum(2.49 - S, S - 3.262)), 9.), px, .0022, .0012, .5)
def panel(mask, pts, scr=True, k=.5, w=.002):
    a = np.array(pts); mm = mask & (S > a[:, 0].min() - .05) & (S < a[:, 0].max() + .05) & (Y > a[:, 1].min() - .05) & (Y < a[:, 1].max() + .05); d = np.full(S.shape, 9., np.float32); d[mm] = seg(S[mm], Y[mm], pts, True); t.line(d, px, w, .001, k)
    if scr:
        c = a.mean(0); q = [tuple(c + (np.array(p) - c) * (1 - .016 / max(.05, np.hypot(*(np.array(p) - c))))) for p in pts]; sub = np.full(S.shape, 9., np.float32); sub[mm] = S[mm]; t.screws(sub, Y, q, float(mu), closed=True)
panel(L, rrect(5.2, 1.3, .30, .185, .05)); panel(R, rrect(5.2, 1.3, .30, .185, .05))   # baggage / service doors
for M in (L, R): panel(M, rrect(.90, 1.36, .36, .125, .03)); panel(M, rrect(6.75, 1.2, .16, .075, .02), k=.4); panel(M, rrect(4.62, .92, .12, .07, .02), k=.35)
# flush door handle, static ports, louvres, fire-access disc
hd = seg(S, Y, [(2.90, 1.545), (3.03, 1.545)]); hd = side(L & near, hd); lay(t.c, GREY * .5, cov(hd - .017, px)); lay(t.c, WHITE * .8, cov(hd - .009, px)); t.h -= .002 * cov(hd - .017, px)
for M in (L, R):
    d = side(M, np.hypot(S - 1.98, Y - 1.36)); lay(t.c, GREY, cov(np.abs(d - .02) - .002, px)); lay(t.c, GREY * .6, cov(d - .006, px))
    for i in range(6): lay(t.c, GREY * .45, cov(side(M, seg(S, Y, [(6.02 + i * .022, 1.60), (6.035 + i * .022, 1.655)])) - .0045, px))
    d = side(M, np.hypot(S - 6.1, Y - 1.33)); lay(t.c, WHITE, cov(d - .026, px)); lay(t.c, np.array([150, 28, 26.]), cov(d - .017, px))
t.c *= (1 - .35 * np.exp(-np.clip(Wn, 0, 1) / .010) * (Wn > 0))[..., None]  # contact shade round the gaskets
t.save('fus', mu, mv)

# ---------- wing 2048 x 2048: u = y / 6, v = (upper .25 | lower .75) + (s - 4.6) / 2.05 * .245 ----------
W = H = 2048
U = np.tile(((np.arange(W) + .5) / W * 6).astype(np.float32), (H, 1)); vv = np.tile(((np.arange(H) + .5) / H)[:, None], (1, W)).astype(np.float32); upper = vv < .5
Q = 4.6 + (vv - np.where(upper, .25, .75)) / .245 * 2.05; mu, mv = 6 / W, 2.05 / .245 / H; px = 4e-3
t = Tex(W, H)
le = lambda y: 3.45 + .034 * y
ch = lambda y: 1.95 - .139 * y
fr = lambda k: (lambda y: le(y) + k * ch(y))
def sp(k, a, b, M, kk=.35): d = np.where(M & (U > a) & (U < b), np.abs(Q - fr(k)(U)), 9.); t.line(d, px, .0018, .0008, kk)
sp(.16, 1.5, 5.52, upper, .3); sp(.16, 1.5, 5.52, ~upper, .3); sp(.62, 1.3, 5.5, ~upper, .3)
for y in (1.3, 5.5): t.line(np.where((Q > fr(0)(U) - .1), np.abs(U - y), 9.), px, k=.35)
def pan(M, pts, scr=True):
    d = np.where(M, seg(U, Q, pts, True), 9.); t.line(d, px, k=.4)
    if scr: t.screws(np.where(M, U, 99.), Q, pts, px, .07, .004, True)
for y in (1.75, 2.5, 3.25, 4.0, 4.75): pan(~upper, smoothpts([(y - .13, fr(.4)(y)), (y, fr(.4)(y) - .075), (y + .13, fr(.4)(y)), (y, fr(.4)(y) + .075)], 8))
d = np.where(upper, np.hypot(U - 4.35, Q - fr(.33)(4.35)), 9.); t.line(np.abs(d - .045), px, k=.6); lay(t.c, GREY * 1.6, cov(d - .038, px)); t.line(np.where(d < .03, np.abs(Q - fr(.33)(4.35)), 9.), px, .004, .001, .5)
t.save('wing', mu, mv)

# ---------- tail 2048 x 1024: u = y / 2.8, v = (.25 | .75) + (s - 8.45) / 2.1 * .48 ----------
W, H = 2048, 1024
U = np.tile(((np.arange(W) + .5) / W * 2.8).astype(np.float32), (H, 1)); vv = np.tile(((np.arange(H) + .5) / H)[:, None], (1, W)).astype(np.float32); upper = vv < .5
Q = 8.45 + (vv - np.where(upper, .25, .75)) / .48 * 2.1; mu, mv = 2.8 / W, 2.1 / .48 / H; px = 4e-3
t = Tex(W, H); t.c[:] = NAVY
le = 7.74 + .38 * U; c = 1.29 - .233 * U; xc = (Q - le) / c
dg = (U - 1.75) + (Q - 8.8) * 1.1   # diagonal white tip field with the pinline
lay(t.c, WHITE, cov(-(dg - .22), px)); lay(t.c, PIN, cov(np.abs(dg - .10) - .009, px))
t.line(np.where((U > .45) & (U < 2.4), np.abs(xc - .3) * c, 9.), px, k=.25)
for y in (.95, 1.75): t.line(np.where(xc > .62, np.hypot((U - y), np.maximum(0, np.abs(xc - .66) * c - .03)), 9.), px, k=.3)
t.save('tail', mu, mv)

# ---------- nacelle 2048 x 1024: u = .02 + (s - 4.9) / 2.35 * .96, v = phi / 2 pi ----------
S = np.tile((4.9 + ((np.arange(W) + .5) / W - .02) / .96 * 2.35).astype(np.float32), (H, 1)); PH = np.tile(((np.arange(H) + .5) / H * 2 * np.pi)[:, None], (1, W)).astype(np.float32); mu, mv = 2.35 / .96 / W, 1.75 / H; px = 2.5e-3
t = Tex(W, H); a = np.minimum(PH, 2 * np.pi - PH)
for s0 in (5.52, 6.28, 6.98): t.line(np.abs(S - s0), px, k=.4)
t.line(np.where((S > 5.52) & (S < 6.98), np.abs(a - 1.9) * .29, 9.), px, k=.4); t.line(np.where((S > 5.52) & (S < 6.28), a * .29, 9.), px, k=.4)
y = a - (2.35 - .55 * np.clip((S - 5.4) / 1.6, 0, 1)); lay(t.c, NAVY, cov(-(y) * .29, px) * cov(5.05 - S, px)); lay(t.c, PIN, cov(np.abs(y + .1) * .29 - .006, px) * cov(5.05 - S, px))
for s0 in (5.70, 6.05):
    for sg in (1, -1): d = np.hypot(S - s0, (PH - np.pi - sg * 1.55) * .29); t.line(np.abs(d - .022), px, k=.4)
t.save('nac', mu, mv)
print('textures ok')
