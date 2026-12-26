# Concorde liveries (Air France, Singapore Airlines / British Airways) painted from pieces of the GPL A380 repaints,
# projected on the model with the position map of uvpos.mjs.
#   node tools/gltf/uvpos.mjs assets/models/concorde.glb '^Fuselage$' 4096 _dbg/conc4.bin ; python tools/gltf/paint_extra.py
import io, json, os, struct
import numpy as np
from PIL import Image, ImageDraw
A = '_dbg/liv2/a380/'; OUT = 'assets/liveries/'
op = lambda p: Image.open(p).convert('RGB')
def save(im, ac, id, mat):
    d = f'{OUT}{ac}/{id}'; os.makedirs(d, exist_ok=True)
    im.save(f'{d}/{mat}.jpg', quality=85); im.resize((512, 512), Image.LANCZOS).save(f'{d}/{mat}_lo.jpg', quality=82)
def cut(im, bg, lo=30, hi=110):  # piece with soft alpha by distance from its background colour, trimmed
    a = np.asarray(im).astype('f4'); d = np.abs(a - np.array(bg, 'f4')).max(-1); al = (np.clip((d - lo) / (hi - lo), 0, 1) * 255).astype('u1')
    r = Image.fromarray(np.dstack([np.asarray(im), al])); return r.crop(Image.fromarray(al).point(lambda v: 255 * (v > 60)).getbbox())
fit = lambda im, w=None, h=None: im.resize((max(1, round(w or im.width * h / im.height)), max(1, round(h or im.height * w / im.width))), Image.LANCZOS)
flip = lambda im: im.transpose(Image.FLIP_LEFT_RIGHT)

from PIL import ImageFilter
# ---- Concorde
import sys
if '--fast' in sys.argv: sys.exit()
N = 4096; p = np.fromfile('_dbg/conc4.bin', 'f4').reshape(N, N, 6)
g = open('assets/models/concorde.glb', 'rb').read(); k = struct.unpack('<I', g[12:16])[0]; j = json.loads(g[20:20 + k]); v = j['bufferViews'][j['images'][8]['bufferView']]
T = np.asarray(Image.open(io.BytesIO(g[28 + k + v.get('byteOffset', 0):][:v['byteLength']])).convert('RGB')).astype('f4')
K = 40; Z0 = -31.75; Y1 = 8.6  # canvas: 40 px / m, x = z - Z0 (nose left), y = Y1 - y
m = np.abs(p[..., 3:]).sum(-1) > 0; cx = (p[..., 2] - Z0) * K; cy = (Y1 - p[..., 1]) * K; U = K / 19.394
side = np.where(p[..., 3] > 0, 1, -1)
F = lambda x, y: (x * U, (y - 78) * U + 4)  # picture coordinates of the side view -> canvas
isfin = m & (cx > 850 * U) & (cy < F(0, 163)[1]) & (np.abs(p[..., 0]) < 1.2)
sat = T.max(-1) - T.min(-1)
box = lambda x0, y0, x1, y1: m & (cx > x0 * U) & (cx < x1 * U) & (cy > F(0, y0)[1]) & (cy < F(0, y1)[1])
mark = (box(195, 168, 296, 206) & (sat > 28)) | (box(262, 184, 366, 208) & ((T.mean(-1) < 200) | (sat > 24)))
mark = np.asarray(Image.fromarray((mark * 255).astype('u1')).filter(ImageFilter.MaxFilter(9))) > 128
prof = np.zeros((400, 3)); ref = box(370, 160, 450, 230) & (np.abs(p[..., 3]) > .2); cyi = np.clip(cy, 0, 399).astype(int)
ry, rt = cyi[ref], T[ref]; o = np.argsort(ry, kind='stable'); ry, rt = ry[o], rt[o]; e = np.searchsorted(ry, np.arange(401))
for y in range(400): prof[y] = np.median(rt[e[y]:e[y + 1]], 0) if e[y + 1] - e[y] > 20 else (prof[y - 1] if y else (222, 228, 232))
base = T.copy(); base[mark] = prof[cyi[mark]]; base[isfin] = (226, 231, 235)
W, H = int(62.5 * K), int(11 * K)
def persp(im, src, dst):
    M = []; 
    for (x, y), (X, Y) in zip(dst, src): M += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
    return im.transform((W, H), Image.PERSPECTIVE, np.linalg.solve(np.array(M, 'f8'), np.array([v for q in src for v in q], 'f8')), Image.BICUBIC)
def bake(id, fin=None, warp=None, logo=None, lw=2.2, lpos=(1022, 128), title=None, th=0.62, band=None, extra=None, sides=(-1, 1)):
    out = base.copy() if len(sides) > 1 else np.where((side == sides[0])[..., None], base, T); zone = m & (cx >= 0) & (cx < W - 1) & (cy >= 0) & (cy < H - 1) & (isfin | (np.abs(p[..., 3]) > 0.3)) & (np.abs(p[..., 0]) < 1.75) if not hasattr(bake, 'z') else bake.z; bake.z = zone
    for sd in sides:  # nose left on the canvas; lettering is turned round for the right side
        C = Image.new('RGBA', (W, H)); d = ImageDraw.Draw(C)
        if band: [d.rectangle((F(x0, 0)[0], F(0, y0)[1], F(x1, 0)[0], F(0, y1)[1]), fill=col) for x0, y0, x1, y1, col in band]
        if fin: d.rectangle((850 * U, 0, W, F(0, 163)[1]), fill=fin)
        if warp: w = persp(op(A + warp).convert('RGBA'), [(1637, 750), (1931, 430), (2045, 430), (1894, 794)], [F(918, 163), F(1006, 77), F(1062, 77), F(1084, 163)]); C.alpha_composite(w.crop((0, 0, W, int(F(0, 163)[1]))))
        if logo: l = fit(logo, w=lw * K); l = l if sd < 0 else flip(l); x, y = F(*lpos); C.alpha_composite(l, (int(x - l.width / 2), int(y - l.height / 2)))
        if title: l = fit(title, h=th * K); l = l if sd < 0 else flip(l); C.alpha_composite(l, (int(278 * U), int(F(0, 197)[1] - l.height / 2)))
        c = np.asarray(C).astype('f4'); q = zone & (side == sd); q[1950:] = False  # (the lower half of the sheet is the wing)
        s4 = c[cy[q].astype(int), cx[q].astype(int)]; al = s4[:, 3:] / 255; sh = np.where(isfin[q][:, None], 1, np.clip(base[q].mean(-1, keepdims=True) / 225, 0.5, 1.08))
        out[q] = out[q] * (1 - al) + s4[:, :3] * al * sh
    save(Image.fromarray(np.clip(out, 0, 255).astype('u1')), 'concorde', id, 'Fuselage')
if __name__ == '__main__':
    tt = lambda f, x0, x1, y0=0, y1=75: cut(op(A + f).crop((200 + 2 * x0, 740 + 2 * y0, 200 + 2 * x1, 740 + 2 * y1)), (254, 254, 254))
    fl_ = lambda f, bx, bg, **k: cut(op(A + f).crop([int(1550 + bx[0] / .8), int(400 + bx[1] / .8), int(1550 + bx[2] / .8), int(400 + bx[3] / .8)]), bg, **k)
    navy = tuple(op(A + '9V-5KA.png').getpixel((1840, 780))); lh = tuple(op(A + 'D-AIMB.png').getpixel((1760, 740)))
    bake('afr', warp='F-HPJC.png', title=tt('F-HPJC.png', 110, 360, 38, 62), th=0.55)
    bake('sia', fin=(4, 28, 68), logo=fl_('9V-5KA.png', (128, 85, 296, 288), (2, 28, 68)), lw=2.3, lpos=(1018, 122), title=tt('9V-5KA.png', 122, 498, 40, 67), th=0.5, band=[(262, 203.5, 830, 206.5, (4, 28, 68)), (262, 207.2, 830, 208.6, (236, 160, 10))], sides=(-1,))  # G-BOAD 1977-80: left side only, the right side stayed British Airways
