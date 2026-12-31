# Aegean Airlines paint (2020 livery) for the A320: drawn as a side view in metres and laid on the skin through the
# position of every texel. Base = the panel lines, windows and placards of the community skin (GPL-2.0), see CREDITS.txt.
#   python -I tools/gltf/texels.py assets/models/a320.glb Fuse-Main 4096 _dbg/gr/aee/hi/     positions of the texels (2 minutes)
#   python -I tools/gltf/a320_aegean.py [small]                                           writes _dbg/liv2/a320/AEE-*.png
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
Image.MAX_IMAGE_PIXELS = None
SMALL = 'small' in sys.argv
D = '_dbg/gr/aee/' + ('' if SMALL else 'hi/'); SRC = '_dbg/liv2/a320/'
WHITE, NAVY, SKY = (242, 242, 242), (16, 43, 114), (130, 182, 226)
S = 110 if SMALL else 220                                   # points per metre of the side view
Z0, Y0, W, H = -19.2, 8.9, 38.4, 11.2
im = lambda: Image.new('RGB', (int(W * S), int(H * S)), WHITE)
X = lambda z: (z - Z0) * S
Y = lambda y: (Y0 - y) * S
# photograph (cut-out, 3.5 times enlarged) -> metres: landmarks along the fuselage, scale of the height
PX, PZ = [209, 325, 353, 993.4, 1020.9, 1162.9, 1225], [-18.8, -14.28, -13.26, 10.38, 11.36, 16.34, 18.72]
def at(p): u, v = 820 + p[0] / 3.5, 180 + p[1] / 3.5; return float(np.interp(u, PX, PZ)), 2.76 - (v - 352) / 27.1
def bow(pts, n=14):                                         # smooth line through points
    p = np.array([pts[0], *pts, pts[-1]], float); out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [tuple(q) for q in out] + [tuple(p[-1])]
def shape(d, col, *lines): d.polygon([(X(z), Y(y)) for l in lines for z, y in (at(q) for q in l)], fill=col)

EDGE = bow([(750, 530), (722, 572), (690, 617), (652, 655), (607, 706), (560, 757), (518, 795), (470, 832), (430, 866), (380, 908), (330, 948), (280, 985), (230, 1016)])
BAND = bow([(607, 706), (562, 748), (512, 788), (455, 828), (400, 862), (330, 898), (240, 936), (160, 966), (90, 990), (0, 1016)])
def tail(d):
    shape(d, SKY, EDGE[4 * 14:], BAND[::-1])
    shape(d, NAVY, EDGE, [(1500, 1300), (1500, -80), (1150, -80), (1000, 150), (760, 516)])
    # the two birds: white wings above, light-blue wings below
    shape(d, WHITE, bow([(910, 406), (962, 381), (1008, 336), (1050, 272), (1092, 206), (1150, 150), (1222, 113), (1314, 87)]),
          bow([(1312, 96), (1262, 118), (1215, 152), (1181, 196), (1150, 250), (1116, 310), (1077, 363), (1030, 405)]))
    shape(d, SKY, bow([(1030, 406), (1080, 446), (1120, 506), (1150, 570), (1174, 606), (1200, 632), (1250, 684), (1300, 730)]),
          bow([(1235, 730), (1186, 688), (1130, 632), (1086, 620), (1060, 580), (1035, 530), (1000, 481), (960, 436), (910, 406)]))
    shape(d, WHITE, bow([(1097, 405), (1140, 385), (1175, 346), (1200, 301), (1226, 250), (1262, 215), (1304, 192), (1360, 176)]),
          bow([(1330, 180), (1290, 270), (1265, 320), (1235, 365), (1195, 404)]))
    shape(d, SKY, bow([(1194, 405), (1222, 424), (1246, 462), (1290, 520)]), [(1290, 640)],
          bow([(1240, 582), (1217, 540), (1195, 500), (1165, 455), (1132, 421), (1097, 405)]))

# the letters of the name, in cap heights
def ring(cx, cy, rx, ry, n=2.45): t = np.linspace(0, 2 * np.pi, 181); c, s = np.cos(t), np.sin(t); return [(cx + rx * np.sign(a) * abs(a) ** (2 / n), cy + ry * np.sign(b) * abs(b) ** (2 / n)) for a, b in zip(c, s)]
E = (1.31, [[(0, 0), (1.27, 0), (1.29, .19), (.29, .19), (.29, .405), (1.17, .405), (1.17, .585), (.29, .585), (.29, .81), (1.27, .81), (1.31, 1), (0, 1)]], [])
A = (1.62, [[(0, 0), (.62, 1), (1, 1), (1.62, 0), (1.25, 0), (1.11, .22), (.51, .22), (.37, 0)]], [[(.61, .385), (1.01, .385), (.81, .74)]])
N = (1.49, [[(0, 0), (0, 1), (.33, 1), (1.21, .33), (1.21, 1), (1.49, 1), (1.49, 0), (1.17, 0), (.28, .68), (.28, 0)]], [])
G = (1.46, [ring(.73, .5, .73, .515)], [ring(.745, .5, .45, .325), [(.8, .59), (2, .59), (2, .705), (1.05, .72)], [(1.462, .59), (2, .59), (2, -.2), (1.462, -.2)]], [[(.86, .425), (1.46, .425), (1.46, .59), (.86, .59)], [(1.18, .59), (1.46, .59), (1.46, .17), (1.18, .17)]])
WORD = [(A, .24), (E, .23), (G, .38), (E, .17), (A, .29), (N, 0)]
def letters(mask, u, v, h, wide):                           # u, v = lower left corner in points
    k = wide / sum(l[0] + g for l, g in WORD)
    for l, gap in WORD:
        one = Image.new('L', mask.size); d = ImageDraw.Draw(one); f = lambda p: [(u + a * k, v - b * h) for a, b in p]
        for p in l[1]: d.polygon(f(p), fill=255)
        for p in l[2]: d.polygon(f(p), fill=0)
        for p in (l[3] if len(l) > 3 else []): d.polygon(f(p), fill=255)
        mask.paste(255, (0, 0), one); u += (l[0] + gap) * k
def words(mask, text, font, z0, z1, y0, y1, weight=None):   # text stretched into a box (metres; y = foot and top of its letters)
    f = ImageFont.truetype(font, 300)
    if weight: f.set_variation_by_axes(weight)
    b = f.getbbox(text); t = Image.new('L', (b[2] - b[0] + 8, b[3] - b[1] + 8)); ImageDraw.Draw(t).text((4 - b[0], 4 - b[1]), text, font=f, fill=255)
    w, h = round((z1 - z0) * S), round((y1 - y0) * S); t = t.resize((w, h), Image.LANCZOS); mask.paste(255, (round(X(z0)), round(Y(y1))), t)
F = 'C:/Windows/Fonts/'
def titles(right):                                          # all lettering as seen from its own side; for the right side turned round afterwards
    m = Image.new('L', (int(W * S), int(H * S))); c = lambda z0, z1: (z0, z1)
    if right: c = lambda z0, z1: (2 * Z0 + W - z1, 2 * Z0 + W - z0)
    a, b = c(-12.94, -5.16); letters(m, X(a), Y(1.425), .80 * S, (b - a) * S)
    a, b = c(-12.94, -12.07); words(m, 'A320', F + 'bahnschrift.ttf', a, b, .385, .60, [700, 100])
    a, b = c(5.98, 9.0); words(m, 'aegeanair.com', F + 'GOTHIC.TTF', a, b, 1.50, 1.84)
    a, b = c(6.06, 7.56); words(m, 'SX-DNC', F + 'bahnschrift.ttf', a, b, .245, .575, [600, 90])
    d = ImageDraw.Draw(m); a, b = c(-14.98, -14.52); x, y, r = X((a + b) / 2), Y(1.36), .23 * S     # Star Alliance sign
    for i in range(5):
        t = np.radians(90 + 72 * i); q = lambda k, o: (x + r * k * np.cos(t + o), y - r * k * np.sin(t + o)); d.polygon([q(1, -.42), q(1, .42), q(.36, .30), q(.36, -.30)], fill=150)
    return m.transpose(Image.FLIP_LEFT_RIGHT) if right else m
def flags(img, right):
    d = ImageDraw.Draw(img); z0, z1 = 7.70, 8.12; box = lambda a, b, y1, y0, col: d.rectangle([X(a), Y(y1), X(b), Y(y0)], fill=col)
    w, y0, y1 = z1 - z0, .235, .515; s = (y1 - y0) / 9; f = (lambda t: z1 - t * w) if right else (lambda t: z0 + t * w)
    bar = lambda t0, t1, a, b, col: box(min(f(t0), f(t1)), max(f(t0), f(t1)), b, a, col)
    for i in range(9): bar(0, 1, y1 - (i + 1) * s, y1 - i * s, (13, 94, 175) if i % 2 == 0 else (255, 255, 255))
    bar(0, .37, y1 - 5 * s, y1, (13, 94, 175)); bar(.148, .222, y1 - 5 * s, y1, (255, 255, 255)); bar(0, .37, y1 - 3 * s, y1 - 2 * s, (255, 255, 255))
    e0, e1, g0, g1 = 8.12, 8.55, .47, .755; box(e0, e1, g1, g0, (0, 51, 153)); r = .012 * S
    for i in range(12):
        t = 2 * np.pi * i / 12; u, v = X((e0 + e1) / 2) + .088 * S * np.sin(t), Y((g0 + g1) / 2) - .088 * S * np.cos(t); d.ellipse([u - r, v - r, u + r, v + r], fill=(255, 204, 0))
def doors(img):                                             # white outline of the rear door on the blue
    d = ImageDraw.Draw(img); a = at((607, 652)); b = at((703, 840)); d.rounded_rectangle([X(10.36), Y(2.46), X(11.38), Y(.26)], radius=.17 * S, outline=(225, 228, 233), width=max(1, round(.045 * S)))
EXITS = [(-4.605, -4.12), (-3.775, -3.28)]                     # the two exits over the wing (their lines run under the old letters: drawn again)
def exits(img):
    d = ImageDraw.Draw(img)
    for a, b in EXITS: d.rounded_rectangle([X(a), Y(1.668), X(b), Y(.688)], radius=.1 * S, outline=(172, 174, 176), width=max(1, round(.034 * S)))
def side(right):
    i = im(); d = ImageDraw.Draw(i); tail(d); doors(i); exits(i); flags(i, right); i.paste(NAVY, (0, 0), titles(right)); return i

L, R = side(False), side(True)
if SMALL:
    v = Image.new('RGB', (L.width // 2, L.height)); v.paste(L.resize((L.width // 2, L.height // 2), Image.LANCZOS), (0, 0)); v.paste(R.resize((L.width // 2, L.height // 2), Image.LANCZOS), (0, L.height // 2)); v.save('_dbg/out/aee_side.png')
P, K = np.load(D + 'pos.npy'), np.load(D + 'part.npy'); n = P.shape[0]
base = np.asarray(Image.open(SRC + 'FIN-fuselage.png').convert('RGB').resize((n, n), Image.LANCZOS)).astype(np.float32)
# take the other airline's name, sign and flags away: everything blue becomes white again, lines and windows stay
blue = np.clip((base[..., 2] - base[..., 0]) / 82, 0, 1); a = blue[..., None]; free = (base - a * np.array([10, 16, 92.])) / np.maximum(1 - a, .12)
base = np.where(a > .07, 242, np.where(a > .02, np.clip(free, 0, 246), base))
z, y, x = P[..., 2], P[..., 1], P[..., 0]; have = np.isfinite(z); skin = have & np.isin(K, [42, 112, 18, 21, 24, 27, 8, 10, 12, 7, 104, 105])
row = (y > 1.02) & (y < 1.52)                                        # the row of windows
base[skin & (z > 5.6) & (z < 9.2) & (y > .15) & (y < 2.0) & ~row] = 242     # registration, flags and type name of the other airline (black)
near = np.asarray(Image.fromarray(((blue > .2) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5 if SMALL else 9))) > 0   # rests of its letters along their edges
base[skin & near & (z < 5.5) & (z > -13.2) & (y > .4) & (~row | (base.min(-1) > 175))] = 242
for a, b in EXITS:
    far = np.maximum(np.abs(z - (a + b) / 2) - (b - a) / 2, np.abs(y - 1.178) - .49)   # distance from the outline (inside negative)
    base[skin & (np.abs(far) < .062)] = 242
for s, pic in ((x <= 0, L), (x > 0, R)):
    m = skin & s; q = np.asarray(pic.filter(ImageFilter.BoxBlur(S / 220)) if not SMALL else pic).astype(np.float32)
    u = np.clip((z[m] - Z0) * S - .5, 0, q.shape[1] - 2); v = np.clip((Y0 - y[m]) * S - .5, 0, q.shape[0] - 2); i, j = u.astype(int), v.astype(int); p, r = (u - i)[:, None], (v - j)[:, None]
    c = (q[j, i] * (1 - p) + q[j, i + 1] * p) * (1 - r) + (q[j + 1, i] * (1 - p) + q[j + 1, i + 1] * p) * r
    b = base[m]; shade = np.clip(b / 242, 0, 1.03); grey = np.abs(b - 242).max(-1) > 60
    # stabiliser root plate stays light grey; dark things (windows, openings) stay as they are
    plate = (z[m] > 12.95) & (z[m] < 15.75) & (y[m] > .78) & (y[m] < 2.0) & (b.max(-1) < 226) & (b.min(-1) > 150)
    base[m] = np.where(plate[:, None], b, c * shade)
base[have & (K == 160)] = NAVY                                       # wing tip fences
# colour of the edges carried into the empty texels between the parts, so that no white line shows from far away
full = have.copy()
for _ in range(20 if not SMALL else 10):
    for ax, st in ((0, 1), (0, -1), (1, 1), (1, -1)):
        g, h = np.roll(full, st, ax), np.roll(base, st, ax); m = ~full & g; base[m] = h[m]; full |= m
out = Image.fromarray(np.clip(base + .5, 0, 255).astype(np.uint8)); out.save(SRC + ('AEE-small.png' if SMALL else 'AEE-fuselage.png'), compress_level=3)
# engines: the coloured cowls of another skin in dark blue, lettering on them light
e = np.asarray(Image.open(SRC + 'EZY-engine.png').convert('RGB')).astype(np.float32); sat = np.clip((e[..., 0] - e[..., 2]) / 255, 0, 1); near = (e[..., 0] > 1.6 * e[..., 2] + 20) & (e[..., 1] < .75 * e[..., 0]) & (e[..., 1] > .3 * e[..., 0]) & (sat > .1)
black = np.zeros(sat.shape, bool)
out = e.copy(); k = (e[..., 0] / 255)[..., None]; out[near] = (np.array(NAVY) * (.55 + .45 * k))[near]
Image.fromarray(np.clip(out + .5, 0, 255).astype(np.uint8)).save(SRC + 'AEE-engine.png', compress_level=3)
print('done', n)
