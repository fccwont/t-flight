# Bakes the tileable textures of the clouds (sim/world/clouds.js):
#   assets/textures/clouds3d.bin    128x64x128 x 2 bytes: R = cloud body (Perlin-Worley with two finer Worley octaves), G = billows (Worley fbm)
#   assets/textures/cirrus.webp     1024x1024: R = fibrous cirrus, G = rippled altocumulus, B = large patches
# usage: python tools/bake_clouds.py [3d] [ci]
import os, sys
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures')
what = sys.argv[1:] or ['3d', 'ci']


def smooth(t): return t * t * t * (t * (t * 6 - 15) + 10)


def perlin3(n, P, seed):  # n = (nx, ny, nz) points, P = (px, py, pz) lattice cells per tile
    rg = np.random.default_rng(seed)
    g = rg.normal(size=(*P, 3)); g /= np.linalg.norm(g, axis=-1, keepdims=True)
    ax = [np.arange(n[i], dtype=np.float32) * P[i] / n[i] for i in range(3)]
    i0 = [a.astype(int) for a in ax]; f = [a - i for a, i in zip(ax, i0)]; u = [smooth(t) for t in f]
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                G = g[np.ix_((i0[0] + dx) % P[0], (i0[1] + dy) % P[1], (i0[2] + dz) % P[2])]
                d = G[..., 0] * (f[0] - dx)[:, None, None] + G[..., 1] * (f[1] - dy)[None, :, None] + G[..., 2] * (f[2] - dz)[None, None, :]
                w = (u[0] if dx else 1 - u[0])[:, None, None] * (u[1] if dy else 1 - u[1])[None, :, None] * (u[2] if dz else 1 - u[2])[None, None, :]
                out = out + d * w
    return out.astype(np.float32)


def worley3(n, P, seed):  # 1 - distance to the nearest point (cells per tile P), 0..1
    rg = np.random.default_rng(seed); pts = rg.random((*P, 3)).astype(np.float32)
    ax = [np.arange(n[i], dtype=np.float32) * P[i] / n[i] for i in range(3)]
    i0 = [a.astype(int) for a in ax]; f = [a - i for a, i in zip(ax, i0)]
    md = np.full(n, 9, np.float32)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                p = pts[np.ix_((i0[0] + dx) % P[0], (i0[1] + dy) % P[1], (i0[2] + dz) % P[2])]
                d = (p[..., 0] + dx - f[0][:, None, None]) ** 2 + (p[..., 1] + dy - f[1][None, :, None]) ** 2 + (p[..., 2] + dz - f[2][None, None, :]) ** 2
                np.minimum(md, d, out=md)
    return 1 - np.clip(np.sqrt(md), 0, 1)


def norm(a, lo=0.5, hi=99.5):
    x, y = np.percentile(a, [lo, hi]); return np.clip((a - x) / (y - x), 0, 1)


if '3d' in what:
    n = (128, 64, 128)  # x, y (height), z
    per = sum(perlin3(n, (4 * k, 2 * k, 4 * k), 10 + k) * a for k, a in ((1, .5), (2, .27), (4, .15), (8, .08)))
    per = norm(per)
    w = lambda k, s: worley3(n, (4 * k, 2 * k, 4 * k), s)
    w1, w2, w4, w8 = w(1, 21), w(2, 22), w(4, 23), w(8, 24)
    f1 = w1 * .625 + w2 * .25 + w4 * .125
    pw = np.clip((per - (f1 - 1)) / (2 - f1), 0, 1)  # Perlin pushed out by the Worley cells: round, connected bodies
    f2 = w2 * .625 + w4 * .25 + w8 * .125
    body = norm(np.clip((pw - (f2 - 1) * .6) / (1 - (f2 - 1) * .6), 0, 1) * .75 + f1 * .25)
    bil = norm(w2 * .45 + w4 * .35 + w8 * .2)
    a = np.stack([body, bil], -1).transpose(2, 1, 0, 3)  # z, y, x
    (a * 255 + .5).astype(np.uint8).tofile(os.path.join(OUT, 'clouds3d.bin'))
    print('clouds3d', a.shape, [round(float(v), 3) for v in (a[..., 0].mean(), a[..., 0].std(), a[..., 1].mean(), a[..., 1].std())])
    prev = np.concatenate([a[0, ..., 0], a[0, ..., 1]], 1); Image.fromarray((prev * 255).astype(np.uint8)).resize((1024, 256), 0).save('_shots/cl_noise.png')

if 'ci' in what:
    N = 1024
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N

    def perlin2(X, Y, Px, Py, seed):  # tileable at any coordinates (wraps)
        rg = np.random.default_rng(seed); an = rg.random((Px, Py)) * 2 * np.pi; gx, gy = np.cos(an).astype(np.float32), np.sin(an).astype(np.float32)
        X, Y = X * Px, Y * Py; ix, iy = np.floor(X).astype(int), np.floor(Y).astype(int); fx, fy = X - ix, Y - iy; ux, uy = smooth(fx), smooth(fy)
        o = 0
        for a in (0, 1):
            for b in (0, 1):
                i, j = (ix + a) % Px, (iy + b) % Py
                o = o + (gx[i, j] * (fx - a) + gy[i, j] * (fy - b)) * (ux if a else 1 - ux) * (uy if b else 1 - uy)
        return o

    def fbm(X, Y, px, py, seed, n=5, g=.5): return sum(perlin2(X, Y, px << k, py << k, seed + k) * g ** k for k in range(n))
    # cirrus: fibres drawn out along x, bent by a slow flow field, frayed ends
    wx, wy = fbm(x, y, 3, 3, 1, 4) * .10, fbm(x, y, 3, 4, 9, 4) * .07
    X, Y = x + wx, y + wy
    fib = fbm(X, Y, 3, 26, 31, 5, .62); hook = fbm(X + wy * 1.6, Y + wx * .8, 5, 14, 51, 5, .6)
    body = norm(fbm(x + wx * .6, y + wy * .6, 3, 5, 71, 5, .5), 2, 98)
    ci = norm(fib * .62 + hook * .55, 2, 99.6)
    ci = np.clip((ci * .8 + body * .75 - .62) / .7, 0, 1) ** 1.25
    # altocumulus: small cells in rows
    C = 46; rg = np.random.default_rng(5); px, py = rg.random((C, C)).astype(np.float32), rg.random((C, C)).astype(np.float32)
    Xa, Ya = (x + wx * .5) * C, (y + wy * .5) * C; ix, iy = np.floor(Xa).astype(int), np.floor(Ya).astype(int); md = np.full((N, N), 9, np.float32)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            i, j = (ix + a) % C, (iy + b) % C; md = np.minimum(md, ((ix + a + .15 + .7 * px[i, j] - Xa) * 1.0) ** 2 + ((iy + b + .15 + .7 * py[i, j] - Ya) * 1.25) ** 2)
    cell = 1 - np.clip(np.sqrt(md), 0, 1); ac = np.clip((cell + fbm(x, y, 40, 40, 91, 3) * .5 + (norm(fbm(x, y, 4, 4, 95, 4)) - .5) * .9 - .42) * 1.9, 0, 1)
    big = norm(fbm(x, y, 2, 2, 111, 5, .5), 1, 99)
    im = np.stack([ci, ac, big], -1); Image.fromarray((im * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, 'cirrus.webp'), quality=88, method=6)
    print('cirrus', os.path.getsize(os.path.join(OUT, 'cirrus.webp')) // 1024, 'KB')
    Image.fromarray((np.concatenate([ci, ac, big], 1) * 255).astype(np.uint8)).resize((1536, 512), Image.LANCZOS).save('_shots/cl_ci.png')
