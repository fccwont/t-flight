# Paints of the MiG-29 (9-12) for the model and for sim/f22/skins.js:
#   python -I tools/gltf/jets/mig29_liv.py <Models folder of MiG-29_9-12> <kit folder (layers of the paint kit)> <assets/skins/mig29>
# Repaints of the FlightGear aircraft (GPL-3.0) as they are; the Soviet scheme (picture in the model, <kit>/su_*.png) is put together
# here: camouflage of the standard picture + panel lines, rivets, stencils and fixed parts that all repaints share (median of nine).
import sys, os
import numpy as np
from PIL import Image, ImageFilter, ImageDraw
M, K, O = sys.argv[1:4]; L = f'{M}/Liveries'; os.makedirs(O, exist_ok=True)
def pic(d, n): f = [x for x in os.listdir(f'{L}/{d}') if x.endswith(f'_{n}.png')][0]; im = Image.open(f'{L}/{d}/{f}').convert('RGB'); return im if im.size == (2048, 2048) else im.resize((2048, 2048), Image.LANCZOS)
def arr(im): return np.asarray(im, np.float32)
def smooth(im): return arr(im.resize((1024, 1024), Image.BOX).filter(ImageFilter.MedianFilter(11)).resize((2048, 2048), Image.BILINEAR))
SET = ['Germany_[20]', 'Germany_[29+10]', 'Hungary_Falkon', 'RuAF_Marins', 'RuAF_NAVY', 'RuAF_Pilots_LII', 'RuAF_Strirzy', 'UaAF_[57]', 'UaAF_[61]']
# colours of the Soviet scheme: light grey-blue all over, grey-green fields on top
GREY, GREEN = np.array([160, 168, 170.]), np.array([108, 124, 114.])
for n in (1, 2):
    if os.path.exists(f'{K}/base_{n}.png'): continue
    I = [pic(d, n) for d in SET]; C = np.stack([np.asarray(i) for i in I]); med = np.median(C, 0); spread = np.median(np.abs(C.astype(np.int16) - med[None]), 0).max(-1); del C
    det = np.empty((2048, 2048, 3), np.float32); R = [(np.asarray(i, np.float32) + 6) / (smooth(i) + 6) for i in I]
    for y in range(0, 2048, 256): det[y:y + 256] = np.median(np.stack([r[y:y + 256] for r in R]), 0)
    del R; det = np.clip(det, 0.35, 1.35); fixed = np.asarray(Image.fromarray(np.uint8(np.clip((22 - spread) / 10, 0, 1) * 255)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(0.8)), np.float32)[..., None] / 255
    base = arr(Image.open(f'{M}/MiG-29_{n}.png').convert('RGB').resize((2048, 2048), Image.LANCZOS)); g0, g1 = np.array([148, 157, 160.]), np.array([117, 144, 125.])
    t = np.clip(((base - g0) @ (g1 - g0)) / ((g1 - g0) @ (g1 - g0)), 0, 1); near = np.abs(base - (g0 + (g1 - g0) * t[..., None])).max(-1) < 14; base = np.where(near[..., None], GREY + (GREEN - GREY) * t[..., None], base)
    ao = np.asarray(Image.open(f'{K}/k{n}_{4 if n == 1 else 6}.png'), np.float32); a = ao[..., 3:] / 255 * 0.55; out = base * det; out = out * (1 - a) + ao[..., :3] * a; mask = np.asarray(Image.open(f'{K}/k{n}_1.png'))
    paint = ((mask[..., 1] > 200) & (mask[..., 0] < 90) & (mask[..., 2] < 90))[..., None]; out = np.where(paint, out * (1 - fixed) + med * fixed, med); Image.fromarray(np.uint8(np.clip(out, 0, 255))).save(f'{K}/base_{n}.png'); print(n, 'fixed', float(fixed.mean()), 'paint', float(paint.mean()))

def hubs(im, n):                                               # glaring green of the wheels -> the dark green of the real ones
    if n == 1: return im
    a = arr(im).copy(); r, g, b = a[..., 0], a[..., 1], a[..., 2]; q = (g > 60) & (g > r * 1.7) & (g > b * 1.7); q[:1800] = False; k = g / 174
    for i, v in enumerate((44, 92, 58)): a[..., i] = np.where(q, np.clip(v * k, 0, 255), a[..., i])
    return Image.fromarray(np.uint8(a))

# "blue 10" as at Farnborough 1988: dark blue outline, light inside, on both intakes
def number(im, x, y, h, S=8):
    H = h * S; e = int(0.055 * H); b = int(0.2 * H); w0 = int(0.52 * H); flag = int(0.15 * H); gap = int(0.13 * H); W = flag + b + gap + w0; D = Image.new('RGBA', (W, H), (0, 0, 0, 0)); g = ImageDraw.Draw(D); OUT, IN = (40, 56, 112, 255), (200, 207, 210, 255); c = int(0.12 * H)
    def octa(x0, y0, x1, y1, k, col): g.polygon([(x0 + k, y0), (x1 - k, y0), (x1, y0 + k), (x1, y1 - k), (x1 - k, y1), (x0 + k, y1), (x0, y1 - k), (x0, y0 + k)], fill=col)
    g.polygon([(0, flag + int(0.02 * H)), (flag, 0), (flag + b, 0), (flag + b, H), (flag, H), (flag, flag + b // 2), (0, flag + b)], fill=OUT); g.polygon([(e, flag + e // 2 + int(0.02 * H)), (flag + e // 3, e), (flag + b - e, e), (flag + b - e, H - e), (flag + e, H - e), (flag + e, flag + b // 2 - e), (e, flag + b - int(1.7 * e))], fill=IN)
    x0 = flag + b + gap; octa(x0, 0, W, H, c, OUT); octa(x0 + e, e, W - e, H - e, int(c * 0.85), IN); octa(x0 + b - e, b - e, W - b + e, H - b + e, int(c * 0.5), OUT); octa(x0 + b, b, W - b, H - b, int(c * 0.35), (0, 0, 0, 0))
    d = D.resize((W // S, h), Image.LANCZOS); im.paste(d, (x - W // S // 2, y - h // 2), d)
su = [Image.open(f'{K}/base_{n}.png').convert('RGB') for n in (1, 2)]
c = arr(su[0]).copy(); q = c[1960:, 1985:]; w = q[..., 0] - q[..., 2] > 42; q[w] = np.array([156, 149, 138.]) + np.random.default_rng(1).normal(0, 5, (int(w.sum()), 1)); su[0] = Image.fromarray(np.uint8(np.clip(c, 0, 255)))  # strip above the gun port: bare steel, not the orange of the paint kit
def red(im):                                                   # red service marks printed over blue ones came out pink: plain red
    a = arr(im).copy(); r, g, b = a[..., 0], a[..., 1], a[..., 2]; k = np.clip((np.minimum(r, b) - g - 10) / 20, 0, 1); a[..., 2] = b - k * (b - g) * 0.95; return Image.fromarray(np.uint8(np.clip(a, 0, 255)))
su = [red(x) for x in su]
number(su[0], 1256, 356, 62); number(su[0], 1210, 730, 62)
for n in (1, 2): hubs(su[n - 1], n).save(f'{K}/su_{n}.png')
s = arr(Image.open(f'{L}/Insignia.png').convert('RGBA')).copy(); t = s[..., 1:2] / 255; s[..., :3] = np.array([190, 26, 30.]) * (1 - t) + np.array([232, 232, 228.]) * t; Image.fromarray(np.uint8(s)).resize((308, 563)).save(f'{K}/su_i.png')
for i, d in {'de10': 'Germany_[29+10]', 'de20': 'Germany_[20]', 'pl': 'Poland_[111]_feric', 'sk': 'SlovakiaAF_[0921]'}.items():
    for n in (1, 2): hubs(pic(d, n), n).save(f'{O}/{i}_{n}.webp', quality=88, method=6)
    s = np.array(Image.open(f'{L}/{d}/Insignia.png').convert('RGBA').resize((308, 563), Image.LANCZOS)); s[:16, :, 3] = s[-22:, :, 3] = 0; s[:, :8, 3] = s[:, -8:, 3] = 0; Image.fromarray(s).save(f'{O}/{i}_i.webp', quality=90)
    print(i, [os.path.getsize(f'{O}/{i}_{n}.webp') for n in (1, 2, 'i')])
