# Real paint schemes of the Su-35S for the picture of the FlightGear Su-27SK (GPL-2.0) -> assets/skins/su35/<id>.webp
#   node _dbg/su35w/paintmap.mjs && python -I tools/gltf/jets/su35_paint.py [id ...]
# Panel lines, rivets and soot come out of the twelve liveries of the source (median of their fine detail: camouflage edges fall
# out, everything that is in all of them stays); the colours are painted in space: every texel knows its place on the aircraft.
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
Image.MAX_IMAGE_PIXELS = None
SRC, OUT, S = '_dbg/jets/su27/Models/', 'assets/skins/su35/', 2048  # painted part: left half of the 4096 x 2048 picture
LIV = ['Su-27_Flanker_P01', 'Liveries/AngolaAF', 'Liveries/IAF24S', 'Liveries/IAF24S_2', 'Liveries/PLAAF2Div', 'Liveries/Rus54GvIAP_Fantasy', 'Liveries/RusAF871FR', 'Liveries/USSR177IAP', 'Liveries/USSR582IAP', 'Liveries/USSRGv689IAP', 'Liveries/USSRGv689IAP-2', 'Liveries/GromovTestPilots']
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)

def blur(a, r):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), np.float32)

def base():
    """detail (1 = plain paint), mask of the painted area, picture for everything that is never painted"""
    f = '_dbg/su35w/paintbase.npz'
    if os.path.exists(f): z = np.load(f); return z['d'], z['m'], z['k']
    L, C = [], []
    for n in LIV:
        a = np.asarray(Image.open(SRC + n + '.png').convert('RGB').crop((0, 0, S, S)), np.float32); l = a @ np.array([.3, .59, .11], np.float32); L.append(np.clip((l + 14) / (blur(l, 9) + 14), .35, 1.5)); C.append(a[::2, ::2])
    d = np.median(np.stack(L), 0); C = np.stack(C); sd = C.std(0).mean(-1); m = np.asarray(Image.fromarray(np.clip(sd * 6, 0, 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).resize((S, S), Image.BILINEAR), np.float32) / 255
    k = np.asarray(Image.open(SRC + LIV[8] + '.png').convert('RGB').crop((0, 0, S, S)), np.float32); np.savez_compressed(f, d=d.astype(np.float32), m=m.astype(np.float32), k=k.astype(np.uint8)); return d, m, k

def space():
    """place and normal of every texel; both halves of a mirrored piece share a texel (x is then positive)"""
    f, src = '_dbg/su35w/paintspace.npy', '_dbg/su35w/paintmap.bin'
    if os.path.exists(f) and os.path.getmtime(f) > os.path.getmtime(src): return np.load(f)
    T = np.fromfile(src, np.float32).reshape(-1, 3, 8); M = np.zeros((S, S, 7), np.float32); M[..., 6] = 0
    for t in T:
        u, v = (t[:, 0] % 1.0001) * S * 2, (t[:, 1] % 1.0001) * S
        if u.min() > S: continue
        x0, x1, y0, y1 = int(max(0, u.min() - 2)), int(min(S, u.max() + 3)), int(max(0, v.min() - 2)), int(min(S, v.max() + 3))
        if x1 <= x0 or y1 <= y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); D = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
        if abs(D) < 1e-6: continue
        a = ((v[1] - v[2]) * (X - u[2]) + (u[2] - u[1]) * (Y - v[2])) / D; b = ((v[2] - v[0]) * (X - u[2]) + (u[0] - u[2]) * (Y - v[2])) / D; c = 1 - a - b; lo = np.minimum(np.minimum(a, b), c); e = -3.0 / max(3.0, abs(D) ** .5); q = lo > e
        P = a[..., None] * t[0, 2:8] + b[..., None] * t[1, 2:8] + c[..., None] * t[2, 2:8]; R = M[y0:y1, x0:x1]; w = np.where(lo >= 0, 2, 1); w = np.where(q, w, 0); take = (w > R[..., 6]) | ((w == R[..., 6]) & (w > 0) & (P[..., 0] > R[..., 0] + .05)); R[take, :6] = P[take]; R[take, 6] = w[take]
    np.save(f, M); return M

FONT = 'C:/Windows/Fonts/bahnschrift.ttf'
def font(px, wdth=80, wght=700):
    f = ImageFont.truetype(FONT, px)
    try: f.set_variation_by_axes([wght, wdth])
    except Exception: pass
    return f
def label(t, fill, edge=None, w=9, px=230, wdth=84, wght=700, gap=0):
    """lettering as RGBA float picture; edge: colour of a rim, w: its width in pixels; fill None = only the rim"""
    f = font(px, wdth, wght); b = f.getbbox(t); pad = w + 6; im = Image.new('RGBA', (b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad), (0, 0, 0, 0)); g = ImageDraw.Draw(im); o = (pad - b[0], pad - b[1])
    if edge: g.text(o, t, font=f, fill=edge, stroke_width=w, stroke_fill=edge)
    if gap: g.text(o, t, font=f, fill=gap, stroke_width=w - 6, stroke_fill=gap)
    if fill: g.text(o, t, font=f, fill=fill)
    return np.asarray(im, np.float32)
def star(rim=('#ffffff', '#c3202a'), n=460, fill='#c3202a'):
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); g = ImageDraw.Draw(im); P = lambda r: [(n / 2 + r * (1 if k % 2 == 0 else .382) * np.sin(k * np.pi / 5), n * .53 - r * (1 if k % 2 == 0 else .382) * np.cos(k * np.pi / 5)) for k in range(10)]
    for r, c in zip((n * .5, n * (.46 if rim[0] == '#ffffff' else .405), n * .385), (rim[1], rim[0], fill)): g.polygon(P(r), fill=c)
    return np.asarray(im, np.float32)
def plaaf():
    im = Image.new('RGBA', (900, 460), (0, 0, 0, 0)); g = ImageDraw.Draw(im); g.rectangle((0, 160, 900, 300), fill='#e2b93b'); g.rectangle((14, 176, 886, 284), fill='#b3201f'); a = Image.fromarray(star(('#b3201f', '#e2b93b'), 460, '#b3201f').astype(np.uint8)); im.alpha_composite(a, (220, 0)); return np.asarray(im, np.float32)
def flag():
    im = Image.new('RGBA', (300, 200), '#f2f3f2'); g = ImageDraw.Draw(im); g.rectangle((0, 67, 300, 133), fill='#27418f'); g.rectangle((0, 133, 300, 200), fill='#c02430'); return np.asarray(im, np.float32)
class Paint:
    def __init__(s, d, m, k, M):
        s.d, s.m, s.k = d, m, k.astype(np.float32); s.X, s.Y, s.Z, s.NX, s.NY, s.NZ, s.W = [M[..., i] for i in range(7)]; s.known = s.W > 0; X, Y, Z = s.X, s.Y, s.Z
        s.fin = s.known & (np.abs(X) > 1.9) & (Y > .42) & (Z > 13.9) & (np.abs(s.NX) > .6) & (np.abs(X) < 2.6); s.radome = s.known & (Z < 2.82) & (np.abs(X) < 1); s.stab = s.known & (np.abs(X) > 1.95) & (Z > 16.4) & (Y < .1) & (np.abs(s.NY) > .5)
        s.cap = s.fin & (Y > 3.27 + (Z - 17.17) * .095); s.le = s.fin & (Z < 14.75 + (Y - .4) * .83 + .16) & (Y < 2.1); s.front = s.known & (Z < 9) & ~s.radome
        lim = np.interp(Z, [2.8, 4, 6, 8, 9], [-.02, -.05, .12, .3, .34]); s.top = s.known & (((s.NY > .12) & (Y > -.1)) | (s.front & (Y > lim))) & ~s.fin
        s.c = np.zeros((S, S, 3), np.float32); s.c[:] = 128
    def fill(s, q, c): s.c[q] = hexc(c) if isinstance(c, str) else c[q]
    def stamp(s, L, u, v, q, h, w=None):
        """L on the texels q: u to the right, v up, both in metres from the middle of the label; h: height in metres"""
        H, Wd = L.shape[:2]; w = w or h * Wd / H; i = q & (np.abs(u) < w / 2) & (np.abs(v) < h / 2); a = (u[i] / w + .5) * (Wd - 1); b = (.5 - v[i] / h) * (H - 1); x0, y0 = np.floor(a).astype(int).clip(0, Wd - 2), np.floor(b).astype(int).clip(0, H - 2); fx, fy = (a - x0)[:, None], (b - y0)[:, None]; r = max(1, int(H / h / 93 / 2))
        P = np.zeros_like(L); P[..., :3] = L[..., :3] * (L[..., 3:] / 255); P[..., 3] = L[..., 3]
        if r > 1: P = np.stack([np.asarray(Image.fromarray(np.clip(P[..., j], 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r * .7)), np.float32) for j in range(4)], -1)
        t = (P[y0, x0] * (1 - fx) + P[y0, x0 + 1] * fx) * (1 - fy) + (P[y0 + 1, x0] * (1 - fx) + P[y0 + 1, x0 + 1] * fx) * fy; s.c[i] = s.c[i] * (1 - t[:, 3:] / 255) + t[:, :3]
    def side(s, L, z, y, h, where, w=None):
        """on both flanks, readable from outside"""
        for sx in (-1, 1): s.stamp(L, (s.Z - z) * (1 if sx < 0 else -1), s.Y - y, where & (s.X * sx > 0) & (s.NX * sx > .1), h, w)
    def wings(s, L, x, z, h, under=True):
        for sx in (-1, 1): s.stamp(L, s.X - sx * x, -(s.Z - z), s.known & (s.NY > .5) & ~s.fin, h)
        if under: s.stamp(L, np.abs(s.X) - x, -(s.Z - z), s.known & (s.NY < -.5), h)
    def common(s, cap='#8f9896', glare='#17191b'):
        s.fill(s.known & (s.Z > 2.98) & (s.Z < 3.95) & (np.abs(s.X) < .47 - (3.95 - s.Z) * .12) & (s.Y > .86) & (s.NY > .2), glare)
        for z, y, r, c in ((3.32, .42, .085, '#d9dad2'), (3.62, .3, .035, '#c9cdc9')): s.fill(s.front & ((s.Z - z) ** 2 + (s.Y - y) ** 2 < r * r) & (np.abs(s.NX) > .3), c)
        # cover of the refuelling probe, left side ahead of the windscreen: thin seam
        q = s.known & (s.X < -.18); u, v = np.abs(s.Z - 4.0) - 1.12, np.abs(s.Y - .83) - .085; e = np.maximum(u, v); s.c[q & (np.abs(e) < .011)] *= .45
    def clean(s):
        """detail without the ghosts of the old stars and numbers, and for every texel the nearest painted one (colour runs on past the rim); once for all schemes"""
        f = '_dbg/su35w/paintclean.npz'
        if os.path.exists(f): z = np.load(f); return z['d'], z['i']
        d = 1 + (s.d - 1) * .95; z = s.known & (((np.abs(np.abs(s.X) - 5.2) < 1.3) & (np.abs(s.Z - 15.2) < 1.3) & (np.abs(s.NY) > .5)) | (s.fin & (s.Y > .85) & (s.Y < 3.4))); z = np.asarray(Image.fromarray((z * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)), np.float32) > 0
        g = Image.fromarray(np.clip(d * 127, 0, 255).astype(np.uint8)).resize((S // 2, S // 2), Image.BOX).filter(ImageFilter.MedianFilter(13)).resize((S, S), Image.BILINEAR); g = np.asarray(g, np.float32) / 127; d = np.where(z, g + np.clip(d - g, -.035, .035), d).astype(np.float32)
        I = np.where(s.known, np.arange(S * S, dtype=np.int32).reshape(S, S), -1).astype(np.int32)
        for _ in range(24):
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): r = np.roll(I, (dy, dx), (0, 1)); q = (I < 0) & (r >= 0); I[q] = r[q]
        q = I < 0; I[q] = np.arange(S * S, dtype=np.int32).reshape(S, S)[q]; I = I.reshape(-1); np.savez(f, d=d, i=I); return d, I
    def stabs(s, top=None):
        """stabilisers from above: painted rear half; the front one is bare titanium with welded ribs, coloured by the heat (photograph of 08)"""
        X, q = np.abs(s.X) - 1.85, s.stab & (s.NY > 0); f, w = s.Z - 16.6 - X * .98, 1.45 - X * .45
        if top: s.fill(q, top)
        c = np.empty(s.c.shape, np.float32); c[:] = hexc('#74797a'); t = X / .2; r = np.abs(t - np.floor(t) - .5) * 2; k = np.array([hexc(h) for h in ('#93855f', '#5f7a92', '#8a7478', '#6b8a8c', '#8d7a56')], np.float32)[np.mod(np.floor(t + .5).astype(int), 5)]
        a = (np.clip((r - .45) / .55, 0, 1) * .6)[..., None]; c = c * (1 - a) + k * a; c[(r > .94) | (np.abs(f - w * .52) < .011)] *= .74; c[f < .05] = hexc('#5c6163'); s.fill(q & (f < w), c)
    def strip(s):
        """black light strips high on both sides of the fins"""
        s.fill(s.fin & (np.abs(s.Z - 17.28 - (s.Y - 2.62) * .12) < .032) & (np.abs(s.Y - 2.62) < .185), '#1b1d20')
    def out(s, name, clean=1.0):
        d, I = s.clean(); s.c = s.c.reshape(-1, 3)[I].reshape(S, S, 3)
        # a little wear: broad patches, soot behind the auxiliary intakes and along the seams
        rng = np.random.default_rng(7); n = np.asarray(Image.fromarray((rng.random((64, 64)) * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC), np.float32) / 255; n2 = np.asarray(Image.fromarray((rng.random((420, 420)) * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC), np.float32) / 255
        c = s.c * (d * (1 + (n - .5) * .07 * clean + (n2 - .5) * .05 * clean))[..., None]; g = np.clip((s.Z - 14) / 6, 0, 1) * (np.abs(s.X) < 1.9) * s.known; c *= (1 - .10 * g * clean)[..., None]; m = np.clip(s.m * 1.6 - .3, 0, 1)[..., None]; c = c * m + s.k * (1 - m)
        q = (s.known & (s.Z > 5.8) & (s.Z < 6.34) & (np.abs(s.X) < .445) & (s.Y > 1.0)).reshape(-1)[I].reshape(S, S) # bulkhead and deck behind the seat: plain dark grey with seams and screws
        e = np.minimum(np.abs(np.mod(s.X + .5, .148) - .074), np.abs(np.mod(s.Y + .02, .16) - .08)); u = hexc('#30363a')[None, None] * (1 + (n2 - .5) * .1 + (n - .5) * .12)[..., None]; u[e < .0035] *= .55; c = np.where(q[..., None], u, c)
        full = Image.open(SRC + LIV[8] + '.png').convert('RGB'); full.paste(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)), (0, 0)); os.makedirs(OUT, exist_ok=True); full.save(OUT + name + '.webp', 'WEBP', quality=90, method=5); full.resize((1024, 512), Image.LANCZOS).crop((0, 0, 512, 512)).save(f'_dbg/su35w/pv_{name}.png'); print(name, round(os.path.getsize(OUT + name + '.webp') / 1e6, 2), 'MB')
def pattern(d):
    """three tones of the standard Flanker camouflage out of the livery of the 689th regiment; its red marks are filled from beside them"""
    a = np.asarray(Image.open(SRC + 'Liveries/USSRGv689IAP.png').convert('RGB').crop((0, 0, S, S)), np.float32); h = Image.fromarray(np.clip(a[..., 0] / np.maximum(.5, d), 0, 255).astype(np.uint8)).resize((S // 4, S // 4), Image.BOX); r = np.asarray(h, np.float32).copy()
    red = np.asarray(Image.fromarray(((a[..., 0] - a[..., 2] > 26) * 255).astype(np.uint8)).resize((S // 4, S // 4), Image.BOX).filter(ImageFilter.MaxFilter(9)), np.float32) > 20; z = np.asarray(Image.fromarray((zone(FIN) * 255).astype(np.uint8)).resize((S // 4, S // 4), Image.NEAREST)) > 0; bad = red & z; k = ~bad
    for _ in range(60):
        n, t = np.zeros_like(r), np.zeros_like(r)
        for q in ((0, 1), (0, -1), (1, 0), (-1, 0)): w = np.roll(k, q, (0, 1)); n += w; t += np.roll(np.where(k, r, 0), q, (0, 1))
        f = ~k & (n > 0); r[f] = t[f] / n[f]; k |= f
    r = np.asarray(Image.fromarray(np.clip(r, 0, 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).resize((S, S), Image.BICUBIC), np.float32); return blur(r, 1.5)
FIN = None
def zone(P): return P.fin | (P.known & (np.abs(np.abs(P.X) - 5.2) < 1.6) & (np.abs(P.Z - 15.2) < 1.7))
def cells(u, v, L, rot=0.5, jag=.35):
    """angular patches: the nearest seed (u, v, colour) in a square metric, with a step in the edges"""
    c, s = np.cos(rot), np.sin(rot); best, o = np.full(u.shape, 1e9, np.float32), np.zeros(u.shape + (3,), np.float32); w = np.where(np.mod(np.floor(u / 1.15) + np.floor(v / .95), 2) > 0, jag, -jag)
    for a, b, k in L: du, dv = u - a + w * .5, v - b - w * .3; e = np.maximum(np.abs(du * c + dv * s), np.abs(dv * c - du * s) * 1.15); q = e < best; best[q] = e[q]; o[q] = hexc(k)
    return o

def dark(P, no, top, bot, rad, fin, cap, num, rf, solid):
    P.fill(P.known | True, bot); P.fill(P.top, top); P.fill(P.radome, rad); P.fill(P.fin, fin); P.fill(P.cap, cap); P.fill(P.le, cap if solid else fin); P.stabs(top); P.common(); n = label(no, num if solid else None, '#f1f2f0' if solid else num, 9 if solid else 13, gap=0 if solid else top)
    P.side(n, 4.52, .5, .62, P.front); P.side(star(), 16.86, 2.2, .56, P.fin); P.strip(); P.side(label(no, num if solid else None, '#f1f2f0' if solid else num, 8 if solid else 12, gap=0 if solid else fin), 16.8, 1.66, .38, P.fin); P.side(flag(), 17.55, 2.88, .2, P.fin, .32); P.side(label('ВВС РОССИИ', '#15181b' if solid else '#59646b', wdth=78), 16.3, 1.02, .15, P.fin); P.side(label(rf, '#15181b' if solid else '#59646b', wdth=78, wght=500), 16.3, 1.22, .09, P.fin); P.wings(star(), 5.2, 15.1, .95)
    P.side(np.tile(hexc('#d9b23a')[None, None, :], (20, 4, 1)).astype(np.float32) if False else label('I', '#d9b23a', px=200, wdth=75), 17.05, 2.98, .24, P.fin)
def light(P, no, rf):
    global FIN; FIN = P; r = pattern(P.d); a, b, c = '#abc5cd', '#88b1c1', '#769bb1'; P.fill(P.known | True, '#a3c0ca'); t = P.top | P.fin | (P.stab & (P.NY > 0)); print('tones', np.percentile(r[t], [5, 30, 50, 70, 95])); P.fill(t, a); P.fill(t & (r < 150), b); P.fill(t & (r < 108), c); P.stabs(); P.fill(P.radome, '#9b9d9f'); P.fill(P.cap, '#8f948f'); P.common(); n = label(no, None, '#b3303a', 12, gap='#b0c6cd')
    P.side(n, 4.52, .5, .62, P.front); P.side(star(('#2b4a9c', '#f4f5f4')), 16.78, 2.1, .56, P.fin); P.strip(); P.side(label(no, None, '#b3303a', 12, gap='#abc5cd'), 17.4, 2.96, .31, P.fin); P.side(label('ВВС РОССИИ', '#23303a', wdth=78), 16.2, .92, .14, P.fin); P.side(label(rf, '#23303a', wdth=78, wght=500), 16.05, 1.1, .1, P.fin); P.wings(star(('#2b4a9c', '#f4f5f4')), 5.2, 15.1, .95)
def s902(P):
    g, w, k = '#878e8c', '#d3d6cf', '#515d6b'; P.fill(P.known | True, '#b4b8b0'); t = P.top; L = [(3.4, 0, g), (5.0, 0, g), (6.4, 0, w), (8.3, 0, k), (10.0, .6, k), (10.6, -1.2, g), (12.2, 1.2, w), (12.6, -.6, k), (14.3, .2, g), (16.6, 0, k), (18.6, .1, g), (20.6, 0, k), (12.6, -3.4, w), (14.6, -4.6, k), (15.6, -6.8, g), (12.7, 3.3, g), (14.8, 4.4, w), (15.8, 6.7, k), (13.9, -2.4, g), (14.2, 2.4, k), (17.6, -3.2, w), (19.0, -4.4, k), (17.7, 3.3, k), (19.1, 4.3, g)]; P.fill(t, cells(P.Z, P.X, L, .55)); f = P.fin; P.fill(f, cells(P.Z, P.Y, [(15.0, .8, g), (16.2, 1.5, k), (17.2, 1.9, k), (17.9, 1.1, w), (17.6, 2.6, w), (16.9, 3.3, g), (17.9, 3.6, g), (15.6, 2.2, g)], .35, .22)); q = P.known & (np.abs(P.X) > .8) & (np.abs(P.X) < 2.4) & (P.Z > 10.2) & (P.Z < 12) & (np.abs(P.NX) > .5) & (P.Y < .2); P.fill(q, k)
    P.fill(P.radome, '#868d8a'); P.common(glare='#1a1c1d'); P.side(label('902', None, '#33363f', 12, gap=g), 4.62, .5, .56, P.front); P.side(star(), 16.86, 2.2, .56, P.fin); P.strip(); P.wings(star(), 5.2, 15.1, .95)
def s901(P):
    y, b, g = '#c9a845', '#55483a', '#3f6b4c'; P.fill(P.known | True, '#b3b6b4'); L = [(3.3, 0, g), (4.1, 0, g), (5.4, 0, y), (7.4, 0, b), (9.0, 1.3, y), (9.2, -1.0, y), (10.7, 0, g), (12.2, .9, y), (12.0, -1.3, b), (14.0, 0, y), (16.0, .1, b), (17.8, 0, y), (20.4, 0, g), (12.6, 3.3, b), (14.6, 4.6, y), (15.8, 6.6, g), (12.8, -3.5, y), (14.7, -4.5, g), (15.8, -6.7, b), (14.3, 2.5, y), (14.3, -2.4, y), (17.6, 3.2, y), (19.1, 4.4, b), (17.7, -3.3, g), (19.0, -4.4, y)]; P.fill(P.top, cells(P.Z, P.X, L, .55)); P.fill(P.fin, cells(P.Z, P.Y, [(14.8, .7, g), (15.9, 1.2, y), (16.6, 1.9, b), (17.3, 1.3, b), (17.8, 2.2, y), (18.0, .8, y), (16.4, 2.8, y), (17.5, 3.0, y), (17.3, 3.75, g), (18.1, 1.55, b)], .35, .25))
    P.fill(P.radome, '#7d8894'); P.common(glare='#1a1c1d'); P.side(label('901', None, '#2e323d', 12, gap='#c3c4b4'), 4.62, .5, .56, P.front); P.side(star(), 16.86, 2.2, .56, P.fin); P.strip(); P.wings(star(), 5.2, 15.1, .95)
def china(P):
    P.fill(P.known | True, '#a4aab0'); P.fill(P.top, '#9aa1a9'); P.fill(P.fin, '#9097a0'); P.fill(P.radome, '#83888e'); P.fill(P.cap, '#4c5257'); P.stabs('#9aa1a9'); P.common(); P.side(plaaf(), 17.12, 2.34, .46, P.fin); P.side(label('61272', '#c4a53a', wdth=90, wght=600), 16.62, 1.62, .33, P.fin); P.wings(plaaf(), 5.2, 15.1, .8)
JOB = {'r02': lambda P: dark(P, '02', '#555b68', '#8dbcc6', '#b3b8be', '#50555f', '#a7b3b0', '#c8232c', 'RF-90720', True), 'r08': lambda P: dark(P, '08', '#525a6a', '#9fb0ba', '#7f8388', '#30393e', '#3d484c', '#b5343d', 'RF-93648', False), 'r29': lambda P: light(P, '29', 'RF-95475'), 'p902': s902, 'p901': s901, 'plaaf': china}

if __name__ == '__main__':
    d, m, k = base(); M = space(); want = sys.argv[1:] or list(JOB)
    for n in want: P = Paint(d, m, k, M); JOB[n](P); P.out(n)
