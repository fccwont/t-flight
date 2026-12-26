# Photo base layer for the earth tiles (docs/EARTH_WORLD.md "Photo layer"):
#   python tools/earth/bake_photo.py [TILE ...] [--level 13] [--force]
# Source: EOX "Sentinel-2 cloudless 2017" (layer s2cloudless-2017, EPSG:4326 WMTS, ~10 m/px), licensed
# CC-BY 4.0 (the 2016 / 2017 editions only - later editions are CC BY-NC-SA and must NOT be used).
# Attribution: "Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus
# Sentinel data 2017)". Output per tile: scenery/earth/<TILE>/photo/ov.jpg (2048^2 overview) and 16x16 detail
# sub-tiles d_<row>_<col>.jpg (512^2 with a 1 px border, 8160 px per degree), colour-corrected (de-hazed).
# Raw WMTS tiles are only held in memory.
import io, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'scenery', 'earth')
LAYER = 's2cloudless-2017'
URL = 'https://tiles.maps.eox.at/wmts/1.0.0/' + LAYER + '/default/WGS84/{z}/{r}/{c}.jpg'
args = sys.argv[1:]
LEVEL = int(args[args.index('--level') + 1]) if '--level' in args else 13
FORCE = '--force' in args
N, SUB, BORDER = 16, 512, 1
CONTENT = SUB - 2 * BORDER

def parse(s):
    import re
    m = re.match(r'^([NS])(\d\d)([EW])(\d\d\d)$', s)
    if not m: return None
    return ((1 if m[1] == 'N' else -1) * int(m[2]), (1 if m[3] == 'E' else -1) * int(m[4]), s)

tiles = [parse(a) for a in args if parse(a)]
if not tiles:
    tiles = [parse(n) for n in json.load(open(os.path.join(OUT, 'index.json')))['tiles']]

# Global colour grade (same for every tile, so neighbouring tiles match; 2026-12-21, replaces the per-tile
# dark-object stretch that made dry Anatolian tiles orange and sea-heavy tiles blue): haze floor + gain from the
# Marmara average, fixed white balance, mild desaturation of bright (dry) ground, luminance tone curve L' = A*L^g
# (lifts forests, holds back bright steppe). Runtime: photo.grade == 'g1' -> no per-tile balance (photo.js).
G_LO = np.array([8.8, 33.62, 27.9], np.float32)
G_K = np.array([1.158, 1.305, 1.2046], np.float32) / 255
G_WB = np.array([0.84, 1.07, 1.10], np.float32)
G_DS, G_A, G_G = 0.2, 0.63, 0.78
G_Y = np.array([0.2126, 0.7152, 0.0722], np.float32)
def grade(a):
    x = np.clip((a.astype(np.float32) - G_LO) * G_K, 0, 1)
    lin = x ** 2.2 * G_WB
    L = lin @ G_Y
    t = np.clip((L - 0.06) / 0.34, 0, 1); t = t * t * (3 - 2 * t)
    s = 1 - G_DS * t
    lin = L[..., None] + (lin - L[..., None]) * s[..., None]
    L = np.maximum(L, 1e-4)
    lin *= (G_A * L ** G_G / L)[..., None]
    return (np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)

def fetch(z, r, c):
    for k in range(9):
        try:
            req = urllib.request.Request(URL.format(z=z, r=r, c=c), headers={'User-Agent': 'T-Engine earth baker'})
            with urllib.request.urlopen(req, timeout=30) as f:
                return np.asarray(Image.open(io.BytesIO(f.read())).convert('RGB'))
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            time.sleep(1 + 2 * k)
        except Exception:
            time.sleep(1 + 2 * k)
    raise RuntimeError('fetch failed %d/%d/%d' % (z, r, c))

def bake(lat, lon, name):
    d = 180.0 / (2 ** LEVEL)            # degrees per WMTS tile
    c0, c1 = int((lon + 180) // d), int(((lon + 1 + 180) / d) - 1e-9)
    r0, r1 = int((90 - (lat + 1)) // d), int(((90 - lat) / d) - 1e-9)
    # exact 1 deg window (pixel-is-area); every WMTS tile is graded as it arrives (one global per-pixel grade -> no
    # tile seams) and pasted straight into the window image (low peak memory)
    px = 256 / d
    x0, y0 = ((lon + 180) - c0 * d) * px, ((90 - (lat + 1)) - r0 * d) * px
    xa, ya = round(x0), round(y0)
    sea = tuple(int(v) for v in grade(np.array([[[18, 38, 60]]], np.uint8))[0, 0])
    im = Image.new('RGB', (round(x0 + px) - xa, round(y0 + px) - ya), sea)
    jobs = [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]
    t0 = time.time()
    def job(rc):
        img = fetch(LEVEL, *rc)
        return rc, (Image.fromarray(grade(img[:256, :256])) if img is not None else None)
    with ThreadPoolExecutor(16) as ex:
        for (r, c), timg in ex.map(job, jobs):
            if timg is not None: im.paste(timg, ((c - c0) * 256 - xa, (r - r0) * 256 - ya))
    od = os.path.join(OUT, name, 'photo')
    os.makedirs(od, exist_ok=True)
    im.resize((2048, 2048), Image.LANCZOS).save(os.path.join(od, 'ov.jpg'), quality=85)
    full = N * CONTENT
    # sub-tiles resampled one by one from the window image (box resize; edge rows / columns replicated for the border)
    sx, sy = im.width / full, im.height / full
    size = 0
    for i in range(N):
        for j in range(N):
            ox0, oy0 = j * CONTENT - BORDER, i * CONTENT - BORDER
            cx0, cy0, cx1, cy1 = max(ox0, 0), max(oy0, 0), min(ox0 + SUB, full), min(oy0 + SUB, full)
            t = np.asarray(im.resize((cx1 - cx0, cy1 - cy0), Image.LANCZOS, box=(cx0 * sx, cy0 * sy, cx1 * sx, cy1 * sy)))
            t = np.pad(t, ((cy0 - oy0, oy0 + SUB - cy1), (cx0 - ox0, ox0 + SUB - cx1), (0, 0)), mode='edge')
            f = os.path.join(od, 'd_%d_%d.jpg' % (i, j))
            Image.fromarray(t).save(f, quality=80)
            size += os.path.getsize(f)
    del im
    size += os.path.getsize(os.path.join(od, 'ov.jpg'))
    tj = os.path.join(OUT, name, 'tile.json')
    meta = json.load(open(tj, encoding='utf8'))
    meta['photo'] = {'dir': 'photo/', 'ov': 'ov.jpg', 'n': N, 'size': SUB, 'border': BORDER, 'level': LEVEL, 'bytes': size, 'grade': 'g1'}
    src = meta.setdefault('sources', [])
    txt = 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2017), CC-BY 4.0'
    if isinstance(src, list):
        if txt not in src: src.append(txt)
    else: src['photo'] = txt
    json.dump(meta, open(tj, 'w', encoding='utf8'), ensure_ascii=False)
    print('%s: %d WMTS tiles in %.0f s -> %.1f MB' % (name, len(jobs), time.time() - t0, size / 1048576), flush=True)

for lat, lon, name in tiles:
    if not FORCE and os.path.exists(os.path.join(OUT, name, 'photo', 'd_15_15.jpg')) and json.load(open(os.path.join(OUT, name, 'tile.json'), encoding='utf8')).get('photo', {}).get('grade') == 'g1':
        print(name, 'exists'); continue
    bake(lat, lon, name)
