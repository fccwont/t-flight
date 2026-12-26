# Paint schemes + panel lines of the G 120TP. Called by make_g120tp.mjs: paint.py <workdir> <liverydir>
# Reads fus.f32 (x, Y, window distance, canopy distance on an (s, phi) grid); writes <workdir>/*_col.png, *_nrm.png for the
# default scheme and <liverydir>/<id>/{paint,wing,tail}.jpg (+ _lo) for the others. All artwork is drawn here.
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D, LIV = sys.argv[1], sys.argv[2]
if len(sys.argv) < 4: # one process per scheme
    import subprocess
    sys.exit(max(p.wait() for p in [subprocess.Popen([sys.executable, __file__, D, LIV, i]) for i in ('default', 'thk', 'akro')]))
UL = 8.6
C = lambda *a: np.array(a, np.float32)
WHITE, ORANGE, RED, GREY, MID, BLUE, YEL, BLACK = C(236, 238, 239), C(232, 84, 26), C(188, 20, 28), C(62, 64, 68), C(150, 153, 157), C(20, 48, 112), C(240, 178, 18), C(24, 25, 27)

def cov(d, px): return np.clip(0.5 - d / px, 0, 1)
def lay(img, col, a): img += (col - img) * a[..., None]
def seg(X, Y, pts, closed=False):
    d = np.full(X.shape, 1e9, np.float32); n = len(pts)
    for i in range(n if closed else n - 1):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]; ex, ey = bx - ax, by - ay; L = ex * ex + ey * ey + 1e-12
        t = np.clip(((X - ax) * ex + (Y - ay) * ey) / L, 0, 1); d = np.minimum(d, np.hypot(X - ax - t * ex, Y - ay - t * ey))
    return d
def smoothpts(p, div=12):
    n = len(p); o = []; g = lambda i: p[max(0, min(n - 1, i))]
    for i in range(n - 1):
        a, b, c, d = map(np.array, (g(i - 1), g(i), g(i + 1), g(i + 2)))
        for k in range(div):
            t = k / div; o.append(tuple(b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))))
    return o + [tuple(p[-1])]
def rrect(cx, cy, hx, hy, r):
    o = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for a in range(0, 91, 18): t = np.radians(a0 + a); o.append((cx + sx * (hx - r) + r * np.cos(t), cy + sy * (hy - r) + r * np.sin(t)))
    return o
class Tex:
    def __init__(s, w, h, um, col=WHITE): s.um = um; s.c = np.tile(col, (h, w, 1)).astype(np.float32); s.h = np.zeros((h, w), np.float32)
    def line(s, d, px, w=0.0016, depth=0.0009, k=0.5):
        m = d < .03; d = d[m]; px = np.broadcast_to(px, m.shape)[m]; s.c[m] *= (1 - k * cov(d - w, px))[:, None]; s.h[m] -= depth * np.exp(-(d / (w * 1.3 + px * .6)) ** 2)
    def screws(s, X, Y, pts, px, step=0.06, r=0.0032):
        P = np.array(pts + [pts[0]]); L = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
        for l in np.arange(step / 2, L[-1], step):
            x, y = np.interp(l, L, P[:, 0]), np.interp(l, L, P[:, 1]); w = X.shape[1] / s.um; J = slice(max(0, int((x - .02) * w)), int((x + .02) * w) + 1); XX, YY = X[:, J], Y[:, J]; m = (np.abs(XX - x) < .02) & (np.abs(YY - y) < .02)
            if m.any(): q = cov(np.hypot(XX[m] - x, YY[m] - y) - r, px); s.c[:, J][m] *= (1 - .25 * q)[:, None]; s.h[:, J][m] -= .0004 * q
def out(t, name, ident, mu, mv):
    im = Image.fromarray(np.clip(t.c + .5, 0, 255).astype(np.uint8))
    if ident == 'default':
        im.save(f'{D}/{name}_col.png')
        gu = (np.roll(t.h, -1, 1) - np.roll(t.h, 1, 1)) / (2 * mu); gv = (np.roll(t.h, -1, 0) - np.roll(t.h, 1, 0)) / (2 * mv)
        n = np.dstack([-gu, gv, np.ones_like(gu)]); n /= np.linalg.norm(n, axis=2, keepdims=True); Image.fromarray(((n * .5 + .5) * 255 + .5).astype(np.uint8)).save(f'{D}/{name}_nrm.png')
    else:
        d = f'{LIV}/{ident}'; os.makedirs(d, exist_ok=True); im.save(f'{d}/{name}.jpg', quality=91, subsampling=0); im.resize((512, 512 * im.height // im.width), Image.LANCZOS).save(f'{d}/{name}_lo.jpg', quality=88)
def text(s, fonts=('arialbd.ttf',), size=220):
    f = None
    for n in fonts + ('arialbd.ttf', 'arial.ttf'):
        try: f = ImageFont.truetype(n, size); break
        except OSError: pass
    b = f.getbbox(s); im = Image.new('L', (b[2] + 20, b[3] + 20)); ImageDraw.Draw(im).text((10, 10), s, 255, font=f); return np.asarray(im.crop(im.getbbox()), np.float32) / 255
def stamp(img, T, X, Y, cx, cy, h, col, flip, mask):
    w = h * T.shape[1] / T.shape[0]; u = (X - cx) / w + .5; u = 1 - u if flip else u; v = .5 - (Y - cy) / h; m = mask & (u > 0) & (u < 1) & (v > 0) & (v < 1)
    a = T[(v[m] * (T.shape[0] - 1)).astype(int), (u[m] * (T.shape[1] - 1)).astype(int)]; img[m] += (col - img[m]) * a[:, None]
def roundel(img, d, r, px): # red / white / red rings
    for k, c in ((1, RED), (.68, WHITE), (.36, RED)): lay(img, c, cov(d - r * k, px))
def flag(w=600): # Turkish flag 3:2, official proportions
    h = w * 2 // 3; k = 4; H = h * k; im = Image.new('L', (w * k, H), 0); dr = ImageDraw.Draw(im); cy = H / 2
    disc = lambda cx, r, v: dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=v)
    disc(.5 * H, .25 * H, 255); disc(.5625 * H, .2 * H, 0); cx = (.5625 + .2 - .2 + 1 / 3 - .0 ) * H * 1.0; cx = .8208 * H; r = .125 * H
    dr.polygon([(cx - r * (1 if i % 2 == 0 else .381966) * np.cos(i * np.pi / 5), cy + r * (1 if i % 2 == 0 else .381966) * np.sin(i * np.pi / 5)) for i in range(10)], fill=255)
    return np.asarray(im.resize((w, h), Image.LANCZOS), np.float32) / 255
FLAG = flag()
def put_flag(img, X, Y, cx, cy, h, flip, mask):
    lay(img, RED, mask * cov(np.maximum(np.abs(X - cx) - h * .75, np.abs(Y - cy) - h / 2), .003)); stamp(img, FLAG, X, Y, cx, cy, h, WHITE, flip, mask)

# ---------- fuselage: u = s / UL, v = phi / 2 pi ----------
W, H = 4096, 2048
G = np.fromfile(f'{D}/fus.f32', np.float32).reshape(512, 1024, 4)
up = lambda a: np.asarray(Image.fromarray(a).resize((W, H), Image.BICUBIC), np.float32)
X, Y, Wn, Cn = (up(G[..., i].copy()) for i in range(4)); S = np.tile(((np.arange(W) + .5) / W * UL).astype(np.float32), (H, 1)); PH = np.tile(((np.arange(H) + .5) / H * 2 * np.pi)[:, None], (1, W)).astype(np.float32)
mu = UL / W; per = np.hypot(np.roll(X, -1, 0) - X, np.roll(Y, -1, 0) - Y); per[-1] = per[-2]; mv = np.maximum(np.median(per, 0)[None, :], 2e-4); px = np.maximum(mu, np.minimum(mv, .004)) * 1.2
L, R = X < 0, X >= 0; SPN = S < .36 # spinner strip
cur = lambda p: np.interp(S, *zip(*smoothpts(p))).astype(np.float32)
def fuslage(ident):
    t = Tex(W, H, UL); c = t.c
    if ident == 'default':
        lay(c, ORANGE, SPN * 1.)
        T = text('TC-GTP'); [stamp(c, T, S, Y, 5.72, 1.40, .15, GREY, f, m) for f, m in ((False, L), (True, R))]
        T = text('G 120TP', ('arialbi.ttf',)); [stamp(c, T, S, Y, 2.05, 1.32, .085, MID, f, m) for f, m in ((False, L), (True, R))]
    if ident == 'thk':
        lay(c, RED, SPN * 1.)
        lo = cur([(.4, 1.02), (1.2, 1.06), (2.2, 1.0), (3.4, .93), (4.6, 1.0), (5.8, 1.12), (6.8, 1.2), (8.6, 1.26)]); lay(c, RED, cov(Y - lo, px) * ~SPN)
        lay(c, WHITE * .98, cov(np.abs(Y - lo - .03) - .012, px) * ~SPN); lay(c, RED, cov(np.abs(Y - lo - .055) - .007, px) * ~SPN)
        for f, m in ((False, L), (True, R)): stamp(c, text('TÜRK HAVA KUVVETLERİ'), S, Y, 5.35, 1.335, .088, GREY, f, m); stamp(c, text('120-01'), S, Y, 1.35, 1.42, .1, GREY, f, m)
        roundel(c, np.where(np.abs(S - 6.42) < .3, np.hypot(S - 6.42, Y - 1.30), 9), .105, px)
    if ident == 'akro':
        lay(c, YEL, SPN * 1.)
        b = cur([(.4, 1.30), (1.2, 1.34), (2.0, 1.33), (3.2, 1.22), (4.4, 1.26), (5.4, 1.46), (6.2, 1.7), (8.6, 2.2)]); lay(c, BLUE, cov(Y - b, px) * ~SPN)
        q = cur([(.4, 1.30), (1.2, 1.34), (2.0, 1.33), (3.2, 1.22), (4.4, 1.26), (5.4, 1.46), (6.2, 1.7), (8.6, 2.2)]); w = .008 + .045 * np.clip((S - 1) / 4, 0, 1)
        lay(c, YEL, cov(np.abs(Y - q - w) - w * .8, px) * ~SPN)
        for f, m in ((False, L), (True, R)): stamp(c, text('G 120TP', ('arialbi.ttf',)), S, Y, 5.0, 1.06, .12, WHITE, f, m); stamp(c, text('TC-AKR'), S, Y, 5.95, 1.27, .13, WHITE, f, m)
    # seams: firewall ring, cowl split, upper cowl hatch, canopy surround
    t.line(np.abs(S - 1.90), px, k=.55); t.line(np.where((S > .49) & (S < 1.9), np.abs(Y - (1.225 - .012 * (S - 1.2))), 9.), px, .0018, .0012, .6)
    for s0 in (1.02,): t.line(np.where(Y > 1.2, np.abs(S - s0), 9.), px, k=.4)
    t.line(np.abs(S - 5.62), px, k=.2); t.line(np.where(Y > 1.22, np.abs(S - 7.60), 9.), px, k=.25)
    for s0, y0, y1 in ((1.875, .7, 1.6), (1.925, .7, 1.6)):
        for yy in np.arange(y0, y1, .075):
            J = slice(int((s0 - .01) / mu), int((s0 + .01) / mu)); m = np.abs(Y[:, J] - yy) < .012; q = cov(np.hypot(S[:, J][m] - s0, Y[:, J][m] - yy) - .0032, .003); t.c[:, J][m] *= (1 - .3 * q)[:, None]; t.h[:, J][m] -= .0004 * q
    def panel(mask, pts, scr=True, k=.42):
        a = np.array(pts); mm = mask & (S > a[:, 0].min() - .05) & (S < a[:, 0].max() + .05) & (Y > a[:, 1].min() - .05) & (Y < a[:, 1].max() + .05); d = np.full(S.shape, 9., np.float32); d[mm] = seg(S[mm], Y[mm], pts, True); t.line(d, px, k=k)
        if scr: cc = a.mean(0); q = [tuple(cc + (np.array(p) - cc) * (1 - .014 / max(.05, np.hypot(*(np.array(p) - cc))))) for p in pts]; s2 = np.full(S.shape, 9., np.float32); s2[mm] = S[mm]; t.screws(s2, Y, q, float(mu))
    for M in (L, R): panel(M, rrect(1.45, 1.40, .10, .075, .02)); panel(M, rrect(.80, 1.12, .07, .05, .015), k=.35); panel(M, rrect(6.9, 1.36, .13, .06, .02), k=.3)
    panel(L, rrect(4.92, 1.30, .17, .13, .03)); panel(R, rrect(2.12, 1.12, .1, .07, .02), k=.35)
    # quarter-turn fasteners along the cowl split
    for s0 in np.arange(.6, 1.88, .115):
        for dy in (.022, -.022):
            yy = 1.225 - .012 * (s0 - 1.2) + dy; J = slice(int((s0 - .014) / mu), int((s0 + .014) / mu)); m = np.abs(Y[:, J] - yy) < .014; q = np.hypot(S[:, J][m] - s0, Y[:, J][m] - yy); lay_ = cov(q - .0062, .003) - .6 * cov(q - .0045, .003); t.c[:, J][m] *= (1 - .4 * lay_)[:, None]
    for M in (L, R): # static port, NACA scoop on the rear fuselage, tail-cone vent
        d = np.where(M, np.hypot(S - 5.85, Y - 1.33), 9.); lay(t.c, GREY, cov(np.abs(d - .02) - .002, px)); lay(t.c, GREY * .5, cov(d - .005, px))
        x = (S - 4.80) / .13; hw = .003 + .024 * np.clip(x, 0, 1) ** 1.6; d = np.where(M & (x > 0) & (x < 1), np.abs(Y - 1.555) - hw, 9.); a = cov(d, px); lay(t.c, C(16, 16, 17), a * np.clip(.35 + x, 0, 1)); t.h -= .006 * a * np.clip(x, 0, 1)
        d = np.where(M, np.hypot(S - 7.38, Y - 1.20), 9.); lay(t.c, C(18, 18, 19), cov(d - .022, px)); lay(t.c, MID, cov(np.abs(d - .024) - .003, px))
    # rescue marking below the canopy rail
    T = text('KURTARMA'); 
    for f, m in ((False, L), (True, R)): stamp(t.c, T, S, Y, 3.02, 1.215, .022, RED if ident != 'akro' else WHITE, f, m)
    t.c *= (1 - .3 * np.exp(-np.clip(Wn, 0, 1) / .010) * (Wn > 0))[..., None]
    out(t, 'paint', ident, mu, mv)

# ---------- wing: u = arc / 5.4, v = (.25 upper | .75 lower) + (s - 3.2) / 2.5 * .49 ----------
def wing(ident):
    W = H = 2048
    U = np.tile(((np.arange(W) + .5) / W * 5.4).astype(np.float32), (H, 1)); vv = np.tile(((np.arange(H) + .5) / H)[:, None], (1, W)).astype(np.float32); up = vv < .5
    Q = 3.2 + (vv - np.where(up, .25, .75)) / .49 * 2.5; mu, mv = 5.4 / W, 2.5 / .49 / H; px = 3.4e-3; t = Tex(W, H, 5.4); c = t.c
    le = 2.5 + .028 * (U - 1.1); te = 4.25 - .173 * U; k = np.clip((U - 4.66) / .642, 0, 1); le = le + .55 * k ** 1.35; ch = te - le; xc = (Q - le) / ch
    if ident == 'default':
        pass
    if ident == 'thk':
        lay(c, RED, cov(4.28 + .25 * (Q - 3) - U, px)); lay(c, RED, cov(np.abs(U - 4.22 - .25 * (Q - 3)) - .018, px)); roundel(c, np.hypot(U - 3.35, Q - 3.08), .23, px)
    if ident == 'akro':
        lay(c, BLUE, np.where(up, 0., 1.)); ang = np.degrees(np.arctan2(U + .55, 4.9 - Q)) # rays from a point behind the root
        for a0, a1, col in ((20, 32, BLUE), (44, 52, BLUE), (60, 66, BLUE), (71, 75.5, BLUE), (32, 35, YEL), (52, 54.5, YEL), (66, 68, YEL), (75.5, 77, YEL)):
            r = np.hypot(U + .55, 4.9 - Q); d = np.maximum(a0 - ang, ang - a1) * np.pi / 180 * r; lay(c, col, np.where(up, cov(d, px), 0))
        for i in range(6): a = np.where(~up, cov(np.abs(U - 1.2 - i * .62) - .155, px), 0); lay(c, YEL if i % 2 else WHITE, a) # striped underside: attitude is readable from below
        lay(c, YEL, cov(4.72 - U, px))
    # structure lines, tank panels, fuel cap, walkway, aileron servo hatch
    sp = lambda x, a, b, M, kk=.3: t.line(np.where(M & (U > a) & (U < b), np.abs(xc - x) * ch, 9.), px, .0014, .0007, kk)
    sp(.14, 1.2, 4.6, up, .18); sp(.14, 1.2, 4.6, ~up, .22)
    for y in (1.18, 4.64): t.line(np.where((xc > -.02) & (xc < .74), np.abs(U - y), 9.), px, k=.28)
    def pan(M, pts, scr=True, k=.4):
        a = np.array(pts); mm = M & (U > a[:, 0].min() - .04) & (U < a[:, 0].max() + .04) & (np.abs(Q - a[:, 1].mean()) < .3); d = np.full(U.shape, 9., np.float32); d[mm] = seg(U[mm], Q[mm], pts, True); t.line(d, px, k=k)
        if scr: t.screws(np.where(M, U, 99.), Q, pts, px, .07, .004)
    for y in (1.6, 2.5): pan(~up, rrect(y, 3.10, .10, .07, .04))
    for y in (3.6, 4.2): pan(~up, rrect(y, 3.16, .07, .05, .03), k=.35)
    d = np.where(up, np.hypot(U - 2.62, Q - 2.86), 9.); t.line(np.abs(d - .045), px, k=.5); lay(c, MID, cov(d - .036, px)); t.line(np.where(d < .03, np.abs(Q - 2.86), 9.), px, .004, .001, .5)
    out(t, 'wing', ident, mu, mv)

# ---------- tail atlas: hstab upper / lower, fin port / starboard ----------
def tail(ident):
    W = H = 2048; vv = np.tile(((np.arange(H) + .5) / H)[:, None], (1, W)).astype(np.float32); uu = np.tile(((np.arange(W) + .5) / W)[None, :], (H, 1)).astype(np.float32)
    ho = vv < .4; up = vv < .2; port = (vv >= .4) & (vv < .7)
    U = uu * 2; Q = 7.0 + (vv - np.where(up, .1, .3)) / .19 * 1.35; s = 5.9 + uu * 2.6; Yf = 2.66 - (vv - np.where(port, .405, .705)) / .29 * 1.7
    px = 2e-3; mu, mv = 1.15e-3, 3.2e-3; t = Tex(W, H, 2); c = t.c; fi = ~ho; fHI = 7.65 + .252 * (Yf - 1.32); rud = np.where(fi, np.where(Yf > 2.425, fHI - .17, fHI) - s, 9.)
    xc = (Q - (6.47 + .205 * U)) / (7.545 - .09 * U - 6.47 - .205 * U); chh = 1.075 - .295 * U
    def both(f): f(False, port); f(True, fi & ~port)
    if ident == 'default':
        te = 8.03 + .2407 * (Yf - 1); lay(c, ORANGE, np.where(fi & (Yf < 2.6), cov(np.maximum(rud, te - .008 - .34 * np.clip((2.56 - Yf) / 1.1, 0, 2) - s), px), 0)); both(lambda f, m: stamp(c, text('G 120TP', ('arialbi.ttf',)), s, Yf, 7.36, 1.80, .115, GREY, f, m))
    if ident == 'thk':
        lay(c, RED, np.where(ho, cov(1.45 - U, px), 0)); lay(c, RED, np.where(fi, cov(2.36 - Yf, px), 0)); lay(c, RED, np.where(fi, cov(Yf - 1.50, px), 0)); both(lambda f, m: put_flag(c, s, Yf, 7.66, 2.03, .27, f, m)); both(lambda f, m: stamp(c, text('01'), s, Yf, 7.58, 1.68, .12, GREY, f, m))
    if ident == 'akro':
        lay(c, BLUE, fi * 1.); ox, oy = 6.5, 1.25; ang = np.degrees(np.arctan2(Yf - oy, s - ox)); r = np.hypot(s - ox, Yf - oy)
        for a0, a1, col in ((12, 20, YEL), (27, 34, WHITE), (40, 46, YEL), (50.5, 54, WHITE)): lay(c, col, np.where(fi, cov(np.maximum(a0 - ang, ang - a1) * np.pi / 180 * r, px), 0))
        lay(c, BLUE, np.where(ho & ~up, 1., 0)); lay(c, BLUE, np.where(ho, cov(1.28 - U, px), 0)); lay(c, YEL, np.where(ho, cov(np.abs(U - 1.23) - .035, px), 0))
    t.line(np.where(ho & (xc < .6) & (U > .15), np.abs(U - 1.62), 9.), px, k=.25); t.line(np.where(fi & (Yf > 1.62) & (Yf < 2.6), np.abs(s - (6.97 + .942 * (Yf - 1.834)) - .13), 9.), px, k=.22)
    t.line(np.where(fi & (rud > 0), np.abs(Yf - 2.44), 9.), px, k=.25)
    out(t, 'tail', ident, mu, mv)

for i in sys.argv[3:]: fuslage(i); wing(i); tail(i)
if 'default' not in sys.argv: sys.exit()
# ---------- propeller blade: u = radius fraction, v around the section (0 / 1 = leading edge, < .5 = front) ----------
W, H = 1024, 256; u = np.tile((np.arange(W) + .5) / W, (H, 1)); v = np.tile(((np.arange(H) + .5) / H)[:, None], (1, W)); b = np.tile(C(30, 31, 33), (H, W, 1)).astype(np.float32)
lay(b, C(222, 224, 224), cov(np.abs(u - .955) - .030, .002)); lay(b, C(176, 24, 22), cov(np.abs(u - .905) - .020, .002)); lay(b, C(142, 143, 143), cov(np.minimum(v, 1 - v) - .035, .008) * cov(.33 - u, .004) * cov(u - .985, .004)); Image.fromarray(np.clip(b, 0, 255).astype(np.uint8)).save(f'{D}/blade_col.png')
print('textures ok')
