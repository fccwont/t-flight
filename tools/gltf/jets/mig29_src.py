# Prepares the cockpit of the FlightGear MiG-29_9-12 for tools/gltf/ac2glb.mjs (the original folder stays untouched):
#   python -I tools/gltf/jets/mig29_src.py <original folder> <new folder>
#  - panel pictures hold a day and a night half (switched with 'texturep'): only the day half is kept, the uv follow, so that the
#    panels fit into the common picture (few draw calls) and the lettering keeps its full sharpness
#  - lavender base paint -> the blue-green grey of the real 9.12, black, white and coloured lettering stay as they are
#  - lamps that shine by themselves become ordinary parts; their names go to lamps.json (tools/gltf/jets/mig29.mjs gives them a switch)
#  - the clock is an own one (clock)
#  - glass panes are listed in glass.json (left out: they only put a grey veil over the dials)
import json, os, re, shutil, sys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
PAINT = np.array([129.0, 146.0, 150.0]); L0 = 186.6          # sRGB of the paint where the original has its plain (186, 184, 202)
FACTOR = {'cockpit_9-12_2.png': 0.97}
KEEP = ('Models/Cockpit', 'Models/Submodels/K-36DM')

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def paint(im, k=1.0, green=False):
    a = np.asarray(im.convert('RGBA')).astype(np.float32); r, g, b = a[..., 0], a[..., 1], a[..., 2]; mx = np.maximum(b, 1)
    q = (b - (r + g) / 2) / mx                                 # how blue: 0.085 for the paint, 0 for grey, more for blue lettering
    w = smooth(0.012, 0.045, q) * (1 - smooth(0.13, 0.2, q)) * (1 - smooth(0.05, 0.09, np.abs(r - g) / mx)) * smooth(10, 26, b)
    l = (0.3 * r + 0.59 * g + 0.11 * b) / L0 * k
    for i in range(3): a[..., i] = a[..., i] * (1 - w) + np.clip(PAINT[i] * l, 0, 255) * w
    # pipes and cables: the glaring green of the original -> dark green; the black strips under the rail not quite black
    q = (g > 90) & (g > r * 1.8) & (g > b * 1.8) if green else np.zeros_like(g, bool)
    for i, v in enumerate((44, 78, 50)): a[..., i] = np.where(q, v * g / 190, a[..., i])
    if green: k = mx * 0 + np.maximum(np.maximum(r, g), b); d = k < 22; [a.__setitem__((..., i), np.where(d, np.maximum(a[..., i], 21 + i), a[..., i])) for i in range(3)]
    q = (r > 215) & (g < 48) & (b < 48)                           # signal red a little darker than pure (255, 0, 0)
    for i, v in enumerate((198, 26, 22)): a[..., i] = np.where(q, v, a[..., i])
    # painted reflections on the throttle rails and tubes: plain steel instead of white and blue stripes
    if green:
        k = a.shape[0] / 1000
        for x0, y0, x1, y1 in ((135, 862, 326, 1000), (377, 693, 434, 765), (183, 584, 229, 619), (183, 639, 229, 673)):
            s = a[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)]; m = s[..., :3].mean(-1, keepdims=True); s[..., :3] = 74 + (m - 130) * 0.42 + np.array([-1.0, 0.0, 2.0])
    return Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8), 'RGBA')

shutil.rmtree(OUT, ignore_errors=True)
for k in KEEP:
    shutil.copytree(os.path.join(SRC, k), os.path.join(OUT, k), ignore=shutil.ignore_patterns('cockpit_9-12_*N.png', 'ILS-31cN.png', '*_night.png', '*.psd', '*.xcf*', '*.zip'))

# ---- clock AChS-1: own model, dial and hands (the one of the original comes from another aircraft and has another licence)
def clock(D):
    from PIL import ImageDraw, ImageFont
    from math import cos, sin, pi, radians
    shutil.rmtree(D, ignore_errors=True); os.makedirs(D); S = 4; T = 512 * S; im = Image.new('RGBA', (T, T), (17, 18, 20, 255)); g = ImageDraw.Draw(im); W = (232, 232, 220, 255); C = 224 * S; PX = 216 * S / 0.0305
    F = lambda px: ImageFont.truetype(os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', 'ARIALNB.TTF'), int(px * S))
    def P(x, y, r, a): return (C + x * PX + r * PX * sin(radians(a)), C - y * PX - r * PX * cos(radians(a)))
    def tick(x, y, r0, r1, a, w): g.line([P(x, y, r0, a), P(x, y, r1, a)], fill=W, width=int(w * S))
    def num(x, y, r, a, s, px): g.text(P(x, y, r, a), s, font=F(px), fill=W, anchor='mm')
    g.ellipse([C - 219 * S, C - 219 * S, C + 219 * S, C + 219 * S], fill=(14, 15, 16, 255))
    for i in range(60): tick(0, 0, 0.0272 if i % 5 else 0.0258, 0.0292, i * 6, 1.6 if i % 5 else 4.2)
    for h in (12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11): num(0, 0, 0.0222, h * 30, str(h), 40)
    for y, L in ((0.0105, (('12', 0), ('3', 90), ('6', 180), ('9', 270))), (-0.0105, (('60', 0), ('15', 90), ('30', 180), ('45', 270)))):
        c = P(0, y, 0, 0); r = 0.0083 * PX; g.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=(22, 23, 25, 255), outline=(150, 150, 142, 255), width=int(1.2 * S))
        for i in range(12): tick(0, y, 0.0068 if i % 3 else 0.0064, 0.0079, i * 30, 1.2 if i % 3 else 2.2)
        for s, q in L: num(0, y, 0.0050, q, s, 13)
    num(-0.0118, 0, 0, 0, 'АЧС-1', 14); num(0.0118, 0, 0, 0, 'СССР', 11)
    g.rectangle([456 * S, 0, T, 56 * S], fill=(30, 31, 33, 255)); g.rectangle([456 * S, 64 * S, T, 120 * S], fill=(236, 236, 226, 255)); g.rectangle([456 * S, 128 * S, T, 184 * S], fill=(44, 45, 47, 255)); g.rectangle([456 * S, 192 * S, T, 248 * S], fill=(150, 34, 30, 255)); im.resize((512, 512), Image.LANCZOS).save(os.path.join(D, 'clock.png'))
    O = []; uv = lambda px, py: (px / 512, 1 - py / 512); BL, WH, KN = uv(484, 28), uv(484, 92), uv(484, 156)
    def obj(name, V, Q, sm=False):
        O.append('\n'.join(['OBJECT poly', f'name "{name}"', 'texture "clock.png"', 'crease 40.0', f'numvert {len(V)}'] + ['%.5f %.5f %.5f' % (x, y, -r) for x, r, y in V] + [f'numsurf {len(Q)}'] + ['\n'.join([f'SURF 0x{"3" if sm else "2"}0', 'mat 0', f'refs {len(q)}'] + ['%d %.5f %.5f' % (i, u[0], u[1]) for i, u in q]) for q in Q] + ['kids 0']))
    def ring(name, X, Y, prof, n, col, cap=True, sm=True):     # turned part: prof = [(x, radius)...] from the panel towards the pilot
        V = [(x, X + r * cos(2 * pi * i / n), Y + r * sin(2 * pi * i / n)) for x, r in prof for i in range(n)]; Q = []
        for k in range(len(prof) - 1):
            for i in range(n): j = (i + 1) % n; Q.append([(k * n + i, col), (k * n + j, col), ((k + 1) * n + j, col), ((k + 1) * n + i, col)])
        if cap: Q.append([((len(prof) - 1) * n + i, col) for i in range(n)])
        obj(name, V, Q, sm)
    n = 48; V = [(-0.0030, 0.0305 * cos(2 * pi * i / n), 0.0305 * sin(2 * pi * i / n)) for i in range(n)]; obj('clk.face', V, [[(i, uv(224 + v[1] / 0.0305 * 216, 224 - v[2] / 0.0305 * 216)) for i, v in enumerate(V)]])
    ring('clk.bezel', 0, 0, [(-0.0062, 0.0352), (0.0022, 0.0350), (0.0030, 0.0342), (0.0030, 0.0322), (-0.0030, 0.0305)], 48, BL, cap=False)
    for k, x in (('clk.k1', -0.0285), ('clk.k2', 0.0285)): ring(k, x, -0.0285, [(-0.0062, 0.0052), (0.0070, 0.0052), (0.0078, 0.0045)], 16, KN)
    def hand(name, x, Y, L0, L1, w0, w1): obj(name, [(x, -w0 / 2, Y - L0), (x, w0 / 2, Y - L0), (x, w1 / 2, Y + L1 * 0.86), (x, 0, Y + L1), (x, -w1 / 2, Y + L1 * 0.86)], [[(i, WH) for i in range(5)]])
    hand('clk.h', -0.0022, 0, 0.004, 0.0158, 0.0017, 0.0029); hand('clk.m', -0.0017, 0, 0.005, 0.0242, 0.0013, 0.0022); hand('clk.s', -0.0012, 0, 0.007, 0.0268, 0.0007, 0.0004); ring('clk.hub', 0, 0, [(-0.0026, 0.0017), (-0.0008, 0.0016)], 14, BL)
    hand('clk.fh', -0.0027, 0.0105, 0.0012, 0.0042, 0.0007, 0.0010); hand('clk.fm', -0.0025, 0.0105, 0.0014, 0.0064, 0.0005, 0.0007); hand('clk.sw', -0.0026, -0.0105, 0.0020, 0.0068, 0.0005, 0.0005)
    open(os.path.join(D, 'ACHS-1.ac'), 'w', newline='\n').write('AC3Db\nMATERIAL "clock" rgb 1 1 1  amb 1 1 1  emis 0 0 0  spec 0.3 0.3 0.3  shi 20  trans 0\nOBJECT world\nkids %d\n' % len(O) + '\n'.join(O) + '\n')
    def rot(o, p, f, z=0): return f'<animation><type>rotate</type><object-name>{o}</object-name><property>instrumentation/clock/{p}</property><factor>{f}</factor><center><x-m>0</x-m><y-m>0</y-m><z-m>{z}</z-m></center><axis><x>-1</x><y>0</y><z>0</z></axis></animation>'
    def pick(o, p, hi): return f'<animation><type>pick</type><object-name>{o}</object-name><action><button>0</button><binding><command>property-adjust</command><property>instrumentation/clock/{p}</property><step>1</step><min>0</min><max>{hi}</max><wrap>true</wrap></binding></action></animation>'
    lit = ''.join(f'<object-name>clk.{o}</object-name>' for o in ('face', 'h', 'm', 's', 'fh', 'fm', 'sw'))
    open(os.path.join(D, 'ACHS-1.xml'), 'w', encoding='utf-8').write('<?xml version="1.0"?>\n<PropertyList>\n<path>ACHS-1.ac</path>\n' + f'<animation><type>material</type>{lit}<emission><red>0.8</red><green>0.8</green><blue>0.8</blue><factor-prop>mig29/systems/cockpitlighting/instruments-norm</factor-prop></emission></animation>\n' + '\n'.join([rot('clk.h', 'indicated-sec', 1 / 120), rot('clk.m', 'indicated-sec', 0.1), rot('clk.s', 'indicated-sec', 6), rot('clk.fh', 'inf_sec', 1 / 120, 0.0105), rot('clk.fm', 'inf_sec', 0.1, 0.0105), rot('clk.sw', 'sec_show', 6, -0.0105), pick('clk.k1', 'inf_set', 1), pick('clk.k2', 'sec_set', 2)]) + '\n</PropertyList>\n')
clock(os.path.join(OUT, 'Models/Cockpit/Instruments/ACHS-1'))

# ---- which objects turn to the night half
crop, lamps, glass = {}, [], []
for d, _, F in os.walk(OUT):
    for f in F:
        if not f.endswith('.xml'): continue
        p = os.path.join(d, f); t = open(p, encoding='utf-8', errors='replace').read()
        if 'cockpitlighting/texturep' not in t: continue
        ax = None
        def cut(m):
            global ax
            s = m.group(0)
            if '<type>textranslate</type>' not in s or 'cockpitlighting/texturep' not in s: return s
            v = {k: float(x) for k, x in re.findall(r'<([xyz])>\s*([-\d.]+)\s*</', s)}; ax = 'x' if v.get('x') else 'y'; names.update(re.findall(r'<object-name>([^<]+)</object-name>', s)); return ''
        names = set(); t2 = re.sub(r'<animation>(?:(?!</animation>).)*</animation>', cut, t, flags=re.S)
        open(p, 'w', encoding='utf-8').write(t2); m = re.search(r'<path>([^<]+\.ac)</path>', t)
        if m: crop[os.path.normcase(os.path.join(d, os.path.basename(m.group(1))))] = (ax, names)

# ---- ac files
halves = {}                                                    # picture -> axis
for d, _, F in os.walk(OUT):
    for f in F:
        if not f.endswith('.ac'): continue
        p = os.path.join(d, f); L = open(p, encoding='latin1').read().split('\n'); ax, names = crop.get(os.path.normcase(p), (None, set())); M = []; name = tex = None; obj = {}
        half = set()                                           # pictures of the parts that switch
        for l in L:
            if l.startswith('OBJECT'): name = None
            elif l.startswith('name '): name = l.split('"')[1]
            elif l.startswith('texture ') and ax and (not names or name in names): half.add(os.path.basename(l.split('"')[1]))
        name = None
        for i, l in enumerate(L):
            if l.startswith('MATERIAL'):
                em = [float(x) for x in re.search(r'emis\s+(\S+)\s+(\S+)\s+(\S+)', l).groups()]; tr = float(re.search(r'trans\s+(\S+)', l).group(1)); lit = max(em) > 0.3; M.append((lit, tr))
                if lit: L[i] = re.sub(r'trans\s+\S+', 'trans 0', re.sub(r'emis\s+\S+\s+\S+\s+\S+', 'emis 0 0 0', l)) if tr < 0.5 else re.sub(r'emis\s+\S+\s+\S+\s+\S+', 'emis 0 0 0', l)
            elif l.startswith('OBJECT'): name = tex = None
            elif l.startswith('name '): name = l.split('"')[1]
            elif l.startswith('texture '): tex = l.split('"')[1]
            elif l.startswith('mat ') and name:
                lit, tr = M[int(l.split()[1])]; o = obj.setdefault(name, [0, 0, 0]); o[0] += lit; o[1] += tr > 0.5; o[2] += 1
            elif l.startswith('refs ') and tex:
                n = int(l.split()[1]); R = [L[i + 1 + k].split() for k in range(n)]; U = [[float(r[1]), float(r[2])] for r in R]
                if ax and os.path.basename(tex) in half:          # (every part with such a picture, also the lettering that never switches)
                    halves[os.path.normcase(os.path.join(d, os.path.basename(tex)))] = ax; k = 0 if ax == 'x' else 1; mid = sum(u[k] for u in U) / n
                    for u in U: u[k] = (u[k] - (0.5 if mid > 0.5 else 0)) * 2 if ax == 'x' else (u[k] - (0 if mid < 0.5 else 0.5)) * 2
                for r, u in zip(R, U):
                    r[1], r[2] = (f'{min(1.0, max(0.0, x)):.6f}' if -0.3 < x < 1.3 or re.search(r'cz\d*$', name or '') else f'{x:.6f}' for x in u)  # (cz: click zones, not drawn)
                for k in range(n): L[i + 1 + k] = ' '.join(R[k])
        open(p, 'w', encoding='latin1', newline='\n').write('\n'.join(L)); q = os.path.relpath(p, OUT).replace('\\', '/')
        lamps += [[q, k] for k, o in obj.items() if o[0] * 2 > o[2]]; glass += [[q, k] for k, o in obj.items() if o[1] * 2 > o[2]]

# ---- pictures
n = 0
for d, _, F in os.walk(OUT):
    for f in F:
        if not f.lower().endswith('.png'): continue
        p = os.path.join(d, f); im = Image.open(p); im.load(); w, h = im.size; ax = halves.get(os.path.normcase(p))
        if ax: im = im.crop((0, 0, w // 2, h) if ax == 'x' else (0, 0, w, h // 2)); n += 1
        paint(im, FACTOR.get(f, 1.0), f == 'cockpit_9-12_3.png').save(p)
# seat as in the photographs: black leather and brown caps on the booms instead of purple and crimson
p = os.path.join(OUT, 'Models/Submodels/K-36DM/K-36DM.png'); a = np.asarray(Image.open(p).convert('RGB')).astype(np.int32); r, g, b = a[..., 0], a[..., 1], a[..., 2]
seat = (abs(r - 56) < 12) & (abs(g - 44) < 9) & (abs(b - 44) < 9); cap = (r > 90) & (g < 25); a[seat] = (37, 36, 39); a[cap] = (110, 72, 68); Image.fromarray(a.astype(np.uint8)).save(p); print('seat:', int(seat.sum()), int(cap.sum()), 'pixels')
json.dump(lamps, open(os.path.join(OUT, 'lamps.json'), 'w'), indent=0); json.dump(glass, open(os.path.join(OUT, 'glass.json'), 'w'), indent=0)
print(f'{n} pictures cut to the day half, {len(lamps)} lamps, {len(glass)} glass panes')
