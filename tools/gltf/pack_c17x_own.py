# Own drawings for the general-purpose sheets of the C-17 model (screw heads, compass tape), in the layout that the model uses:
#   python -I pack_c17x_own.py <out dir> [preview.png]   -> RIVETS_ALBD, RIVETS_NORM, RIVETS_COMP, MAGNETICCOMPASS_ALBD (.PNG.DDS)
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bcenc import dds
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
N, S = 512, 3; M = N * S; C = M / 5                      # 5 x 5 cells, drawn three times larger
yy, xx = np.mgrid[0:M, 0:M].astype(np.float32) + 0.5
H = np.zeros((M, M), np.float32); K = np.zeros((M, M, 3), np.float32) + 0.35; A = np.zeros((M, M), np.float32); R = np.zeros((M, M), np.float32) + 0.6; ME = np.zeros((M, M), np.float32); O = np.ones((M, M), np.float32)
st = lambda d, w=0.02: np.clip(0.5 - d / w, 0, 1)            # inside (d < 0) of a shape, soft edge
smo = lambda x: x * x * (3 - 2 * x)
def cell(i, j, sp=1):
    x0, y0 = int(round(i * C)), int(round(j * C)); s = np.s_[y0:int(round((j + 1) * C)), x0:int(round((i + sp) * C))]
    return s, (xx[s] - (i + sp / 2) * C) / (C * 0.47), (yy[s] - (j + 0.5) * C) / (C * 0.47)  # radius of a head = 1
rad = lambda x, y: np.hypot(x, y)
cross = lambda x, y, l, w: np.minimum(np.maximum(np.abs(x) - l, np.abs(y) - w), np.maximum(np.abs(y) - l, np.abs(x) - w))
hexa = lambda x, y, r: np.maximum(np.abs(y) * 0.866 + np.abs(x) * 0.5, np.abs(x)) - r
box = lambda x, y, a, b, r: np.hypot(np.maximum(np.abs(x) - a + r, 0), np.maximum(np.abs(y) - b + r, 0)) - r
def head(i, j, col, rough=0.45, metal=0.5, dome=0.0, sp=1, d=None):
    s, x, y = cell(i, j, sp); r = rad(x, y) - 1 if d is None else d(x, y); m = st(r); K[s] = col; A[s] = m; R[s] = rough; ME[s] = metal; H[s] = 0.035 * smo(np.clip(-r / 0.07, 0, 1)) + dome * np.sqrt(np.clip(-r, 0, 1)); return s, x, y
def cut(s, d, depth, soft=0.05, dark=0.45):
    m = smo(np.clip(0.5 - d / soft, 0, 1)); H[s] -= depth * m; O[s] *= 1 - 0.55 * m; K[s] *= (1 - (1 - dark) * m)[..., None]
def ring(s, x, y, r, w=0.03, depth=0.02): cut(s, np.abs(rad(x, y) - r) - w, depth, 0.04, 0.7)
G, D, B, W = (0.42,) * 3, (0.075, 0.075, 0.08), (0.43, 0.37, 0.18), (0.86, 0.86, 0.85); L = (0.40, 0.40, 0.40)
s, x, y = head(0, 0, (0.17,) * 3); cut(s, cross(x, y, 0.42, 0.075) + 0.10 * rad(x, y), 0.10)
s, x, y = head(1, 0, (0.03, 0.03, 0.032), 0.8, 0, 0.10)
s, x, y = head(2, 0, (0.19,) * 3); t = np.arctan2(y, x); ring(s, x, y, 0.72); cut(s, rad(x, y) - 0.42 - 0.07 * np.cos(6 * t), 0.12)
s, x, y = head(3, 0, B, 0.4, 0.7); cut(s, cross(x, y, 0.52, 0.10), 0.09, dark=0.85)
s, x, y = head(4, 0, L); m = st(rad(x, y) - 0.55); K[s] = K[s] * (1 - m[..., None]) + np.array(B) * m[..., None]; ring(s, x, y, 0.56); cut(s, cross(x, y, 0.28, 0.06), 0.09, dark=0.15)
s, x, y = head(0, 1, (0.02,) * 3, 0.8, 0, 0.06, d=lambda x, y: box(x, y, 0.42, 0.92, 0.42))
s, x, y = head(1, 1, D, 0.5, 0.2); cut(s, hexa(x, y, 0.42), 0.14, dark=0.5)
s, x, y = head(2, 1, W, 0.5, 0); m = st(rad(x, y) - 0.62); K[s] = K[s] * (1 - m[..., None]) + np.array(L) * m[..., None]; ring(s, x, y, 0.63); cut(s, cross(x, y, 0.33, 0.06), 0.08, dark=0.8)
s, x, y = head(3, 1, L, dome=0.10); cut(s, cross(x, y, 0.50, 0.10), 0.09, dark=0.85)
head(4, 1, L)
s, x, y = head(0, 2, (0.025,) * 3, 0.85, 0, 0.16); m = st(rad(x, y) - 0.62, 0.3); K[s] *= (1 - 0.6 * m)[..., None]
s, x, y = head(1, 2, D, 0.5, 0.2); cut(s, np.abs(x) - 0.045, 0.05, dark=0.6); m = st(rad(x, y) - 0.42); H[s] += 0.05 * m; ring(s, x, y, 0.44)
for i, c in ((2, B), (3, L)):
    s, x, y = head(i, 2, L, 0.4, 0.7); q = hexa(x, y, 0.86); m = st(q); K[s] = K[s] * (1 - m[..., None]) + np.array(c) * m[..., None]; H[s] += 0.10 * smo(np.clip(-q / 0.12, 0, 1)); H[s] += 0.06 * np.sqrt(np.clip(1 - (rad(x, y) / 0.45) ** 2, 0, 1)); ring(s, x, y, 0.46)
head(4, 2, W, 0.5, 0)
s, x, y = head(0, 3, L, dome=0.10); cut(s, np.abs(y) - 0.08, 0.10, dark=0.5)
for i, c in ((1, (0.50, 0.02, 0.02)), (2, (0.02, 0.38, 0.02))): # flow indicators: coloured bars behind a ring
    s, x, y = head(i, 3, (0.52, 0.49, 0.44), 0.5, 0.1); q = rad(x, y) - 0.76; m = st(q)[..., None]; b = st(np.abs(np.mod(y + 0.27, 0.54) - 0.27) - 0.13, 0.03)[..., None]; e = np.clip(1.25 - (y / 0.8) ** 2 * 1.1, 0.1, 1)[..., None]
    K[s] = K[s] * (1 - m) + (np.array(W) * 0.8 * (1 - b) + np.array(c) * b) * e * m; H[s] -= 0.10 * smo(np.clip(-q / 0.10, 0, 1)); ME[s] *= 1 - m[..., 0]; O[s] *= 1 - 0.3 * st(np.abs(q) - 0.06, 0.12)
s, x, y = head(3, 3, (0.52, 0.49, 0.44), 0.5, 0.1); q = rad(x, y) - 0.76; m = st(q)[..., None]; K[s] = K[s] * (1 - m) + 0.09 * m; H[s] -= 0.10 * smo(np.clip(-q / 0.10, 0, 1))
s, x, y = head(4, 3, (0.018, 0.021, 0.019), 0.6, 0); ring(s, x, y, 0.66, 0.06, 0.05)
s, x, y = head(0, 4, (0.018, 0.021, 0.019), 0.6, 0); ring(s, x, y, 0.60, 0.06, 0.03)
head(1, 4, (0.018, 0.021, 0.019), 0.6, 0, 0.09)
head(2, 4, (0.36, 0.36, 0.36), 0.45, 0.4, 0.10, 2, lambda x, y: box(x, y, 2.02, 0.98, 0.9))
s, x, y = cell(4, 4); r = rad(x, y) - 0.80; K[s] = 0.006; A[s] = st(r); R[s] = 0.9
# small wear, so that no two heads look stamped from one mould
rng = np.random.default_rng(17); n = np.asarray(Image.fromarray(rng.normal(0, 1, (M // 6, M // 6)).astype(np.float32)).resize((M, M), Image.BICUBIC)); K *= (1 + 0.05 * n)[..., None]; R = np.clip(R + 0.03 * n, 0.2, 1)
down = lambda a: a.reshape(N, S, N, S, -1).mean((1, 3))
gy, gx = np.gradient(H * (C * 0.47)); nx, ny = -gx * 1.5, -gy * 1.5; l = np.sqrt(nx * nx + ny * ny + 1); nor = down(np.stack([nx / l, ny / l], 2)) # (y down, as Direct3D maps have it)
enc = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 1e-6, None) ** (1 / 2.4) - 0.055)
alb = np.concatenate([enc(np.clip(down(K), 0, 1)), down(A)], 2).astype(np.float32); orm = down(np.stack([O, R, ME], 2)).astype(np.float32)
dds(os.path.join(OUT, 'RIVETS_ALBD.PNG.DDS'), alb, b'DXT5'); dds(os.path.join(OUT, 'RIVETS_NORM.PNG.DDS'), nor.astype(np.float32), b'BC5S'); dds(os.path.join(OUT, 'RIVETS_COMP.PNG.DDS'), orm, b'DXT1')
# compass tape: one turn over 976 of 1024 px, numbers over ticks every 5 degrees
Z = 4; im = Image.new('L', (1024 * Z, 128 * Z)); g = ImageDraw.Draw(im); f = ImageFont.truetype('C:/Windows/Fonts/bahnschrift.ttf', 34 * Z)
for k in range(73):
    X = (26 + k * 976 / 72) * Z; g.rectangle([X - 1.6 * Z, (72 if k % 2 == 0 else 80) * Z, X + 1.6 * Z, 100 * Z], fill=255)
for k, t in enumerate(['N', '33', '30', 'W', '24', '21', 'S', '15', '12', 'E', '6', '3', 'N']): g.text(((26 + k * 976 / 12) * Z, 52 * Z), t, font=f, fill=255, anchor='mm')
a = np.asarray(im, np.float32).reshape(128, Z, 1024, Z).mean((1, 3)) / 255; tape = np.concatenate([np.full((128, 1024, 3), 0.86, np.float32), a[..., None]], 2); dds(os.path.join(OUT, 'MAGNETICCOMPASS_ALBD.PNG.DDS'), tape, b'DXT5')
if len(sys.argv) > 2:
    c = Image.new('RGB', (1536, 512 + 192)); bg = 0.35; p = lambda q: Image.fromarray((np.clip(q, 0, 1) * 255).astype(np.uint8)); c.paste(p(alb[..., :3] * alb[..., 3:] + bg * (1 - alb[..., 3:])), (0, 0)); c.paste(p(np.concatenate([nor * 0.5 + 0.5, np.full((N, N, 1), 0.9)], 2)), (512, 0)); c.paste(p(orm), (1024, 0)); c.paste(p(np.repeat(a[..., None], 3, 2)).resize((1536, 192)), (0, 512)); c.save(sys.argv[2])
print('own sheets written')
