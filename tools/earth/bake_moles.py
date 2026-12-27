"""Breakwaters, groynes and piers -> sim/world/earth/molesData.js

They are 3 to 20 m wide: in the 40 m cells of the land cover and the heights a breakwater is a row of single cells that sticks out of
the sea like a ladder. The game builds them from the OpenStreetMap outlines instead (moles.js) and takes those cells out of the land.

  1. outlines (ODbL, once):  curl -A generic-client --data-urlencode "data@tools/earth/moles.overpassql" https://overpass-api.de/api/interpreter -o _dbg/moles/raw.json
  2. python tools/earth/bake_moles.py [_dbg/moles/raw.json]
"""
import collections, gzip, json, math, os, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '_dbg/moles/raw.json')
U = 524288  # map units per tile (0.2 m)
E = json.load(open(RAW, encoding='utf-8'))['elements']
tiles = {t for t in os.listdir(os.path.join(ROOT, 'scenery/earth')) if len(t) == 7 and t[0] == 'N'}
wetness = {}

def water(T):
    if T not in wetness:
        d = os.path.join(ROOT, 'scenery/earth', T); m = json.load(open(os.path.join(d, 'tile.json'), encoding='utf-8')); n = m['landcover']['n']
        wetness[T] = np.frombuffer(gzip.open(os.path.join(d, m['landcover']['file'])).read(), np.uint8)[3 * n * n:4 * n * n].reshape(n, n) / 255.0
    return wetness[T]

def thin(P, eps):  # Douglas-Peucker
    keep = np.zeros(len(P), bool); keep[0] = keep[-1] = True; st = [(0, len(P) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        d = P[b] - P[a]; q = P[a + 1:b] - P[a]; L = math.hypot(*d)
        t = np.clip(q @ d / (L * L), 0, 1) if L > 1e-6 else np.zeros(len(q)); r = np.hypot(*(q - t[:, None] * d).T); k = int(r.argmax())
        if r[k] > eps: keep[a + 1 + k] = True; st += [(a, a + 1 + k), (a + 1 + k, b)]
    return P[keep]

def inside(P, x, y):
    c = False; j = len(P) - 1
    for i in range(len(P)):
        if (P[i][1] > y) != (P[j][1] > y) and x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]: c = not c
        j = i
    return c

W = []
for e in E:
    g, tg = e['geometry'], e['tags']; la = sum(p['lat'] for p in g) / len(g); lo = sum(p['lon'] for p in g) / len(g); a, b = int(la), int(lo); T = 'N%02dE%03d' % (a, b)
    if T not in tiles: continue
    kx, kz = 111320 * math.cos(math.radians(a + 0.5)), 111132.0
    P = np.array([((p['lon'] - b) * kx, (a + 1 - p['lat']) * kz) for p in g]); ring = len(P) > 3 and np.allclose(P[0], P[-1])
    mole = tg['man_made'] != 'pier'
    if ring and tg.get('area') == 'no': ring = False
    L = float(np.hypot(*np.diff(P, axis=0).T).sum()); x, y = P[:-1].T; X, Y = P[1:].T; A = abs(float((x * Y - X * y).sum())) / 2
    if ring and (A < (40 if mole else 14) or L < 14) or not ring and L < (12 if mole else 7): continue
    # open water beside it?
    w = water(T); n = len(w); s = np.linspace(0, 1, 25); acc = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))] / max(L, 1e-6)
    sx, sy = np.interp(s, acc, P[:, 0]), np.interp(s, acc, P[:, 1]); wet = []
    for r in (45, 75, 110):
        for k in range(8): wet.append(w[np.clip(((sy + r * math.sin(k * math.pi / 4)) / kz * n).astype(int), 0, n - 1), np.clip(((sx + r * math.cos(k * math.pi / 4)) / kx * n).astype(int), 0, n - 1)])
    if np.mean(wet) < 0.22: continue
    try: wd = float(str(tg.get('width', '')).split('-')[0].replace(',', '.').split(' ')[0])
    except ValueError: wd = 0
    wood = tg.get('material') == 'wood' or tg.get('surface') in ('wood', 'boardwalk')
    kind = 2 if mole else 1 if tg.get('floating') == 'yes' else 0
    P = thin(P[:-1] if ring else P, 1.2 if mole else 0.35) if not ring else thin(P, 1.0 if mole else 0.35)[:-1]
    if ring and len(P) < 3 or len(P) < 2: continue
    W.append(dict(T=T, kind=kind, ring=ring, wood=wood, w=wd, P=P, L=L, A=A, k=(kx, kz)))
# the same breakwater drawn twice, as a line and as an outline: the outline wins
by = collections.defaultdict(list)
for w in W: by[w['T']].append(w)
drop = 0
for T, l in by.items():
    R = [w for w in l if w['ring']]
    for w in l:
        if w['ring']: continue
        q = np.linspace(0, len(w['P']) - 1, 12); px, py = np.interp(q, range(len(w['P'])), w['P'][:, 0]), np.interp(q, range(len(w['P'])), w['P'][:, 1])
        for r in R:
            if (r['kind'] == 2) != (w['kind'] == 2): continue
            lo, hi = r['P'].min(0) - 1, r['P'].max(0) + 1
            if w['P'][:, 0].max() < lo[0] or w['P'][:, 0].min() > hi[0] or w['P'][:, 1].max() < lo[1] or w['P'][:, 1].min() > hi[1]: continue
            if sum(inside(r['P'], a, b) for a, b in zip(px, py)) >= 6: w['dup'] = True; drop += 1; break
out = {}
for T, l in sorted(by.items()):
    for w in l:
        if w.get('dup'): continue
        q = np.round(w['P'] / w['k'] * U).astype(int); d = np.vstack([q[:1], np.diff(q, axis=0)])
        # [kind 0 pier 1 floating pier 2 breakwater, + 4 outline, + 8 wood; width in dm (0 = not known); u, v, du, dv, ...]
        out.setdefault(T, []).append([w['kind'] + 4 * w['ring'] + 8 * w['wood'], int(round(w['w'] * 10))] + [int(v) for v in d.ravel()])
p = os.path.join(ROOT, 'sim/world/earth/molesData.js')
with open(p, 'w', encoding='utf-8', newline='\n') as f:
    f.write('// Generated by tools/earth/bake_moles.py from OpenStreetMap (c) OpenStreetMap contributors, ODbL: breakwaters, groynes and piers.\n// tile: [[kind (0 pier, 1 floating, 2 breakwater; + 4 outline, + 8 wood), width in dm, u, v, du, dv, ...]] in 1/524288 of the tile from its north-west corner\n')
    f.write('export const MOLES = ' + json.dumps(out, separators=(',', ':')).replace('"N', '\n"N') + ';\n')
c = collections.Counter((w['kind'], w['ring']) for w in W if not w.get('dup')); print(len(W) - drop, 'of', len(E), 'kept,', drop, 'double,', dict(c), len(out), 'tiles,', os.path.getsize(p), 'bytes,', sum(len(w['P']) for w in W), 'points')
