# itch.io edition (at most 1 GB per file): T-Flight-Setup.exe = installer + game without any region of Türkiye; the regions
# are separate files on the same page. The installer picks up the region zips that lie next to it.
#   python tools/app/build_itch.py [--setup <built setup program>]     from the staged game dist/T-Flight (tools/app/build.py)
#   -> _release/itch/T-Flight-Setup.exe + the region zips (hard links, no extra disk space)
import os, re, struct, sys, zlib, json
from collections import deque
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); STAGE = os.path.join(ROOT, 'dist', 'T-Flight'); OUT = os.path.join(ROOT, '_release', 'itch')
prog = sys.argv[sys.argv.index('--setup') + 1] if '--setup' in sys.argv else os.path.join(ROOT, 'tools', 'app', 'out', 'setup', 'T-Flight-Setup.exe')
STORE = ('.jpg', '.jpeg', '.png', '.webp', '.zip', '.gz'); TILE = re.compile(r'^app/scenery/earth/([NS]\d\d[EW]\d\d\d|packs)/')
README_EARTH = '''TÜRKİYE (gerçek dünya): harita, oyun sayfasında ayrı duran bölge zipleriyle gelir (T-Flight-Earth-<Bölge>.zip).
İstediğin bölgeleri indir, açmadan T-Flight-Setup.exe ile aynı klasöre koy ve kurulumu çalıştır; hepsini kendisi kurar.
Sonradan bölge eklemek için: zip'i app/scenery/earth/ klasörüne çıkar ve oyunu yeniden aç.
'''


def files():
    for d, _, fs in os.walk(STAGE):
        for f in fs:
            p = os.path.join(d, f); rel = os.path.relpath(p, STAGE).replace('\\', '/')
            if not TILE.match(rel): yield p, rel


def pack(job):
    p, rel = job
    with open(p, 'rb') as f: b = f.read()
    if rel == 'OKU-BENI.txt':
        t = b.decode('utf-8-sig'); n = t.index('TÜRKİYE (gerçek dünya)'); e = t.index('Harita verisi:'); b = (t[:n] + README_EARTH + t[e:]).encode('utf-8-sig')
    crc = zlib.crc32(b); m = 0; o = b
    if not rel.lower().endswith(STORE):
        c = zlib.compressobj(7, zlib.DEFLATED, -15); o = c.compress(b) + c.flush(); m = 8
        if len(o) >= len(b): m, o = 0, b
    return rel.encode('utf-8'), m, crc, len(b), o


os.makedirs(OUT, exist_ok=True); exe = os.path.join(OUT, 'T-Flight-Setup.exe'); jobs = sorted(files()); raw = 0
with open(exe + '.tmp', 'wb') as f, ThreadPoolExecutor(5) as ex:
    with open(prog, 'rb') as s: f.write(s.read())
    at = f.tell(); cd = []; q = deque(); it = iter(jobs)
    for j in it:
        q.append(ex.submit(pack, j))
        if len(q) >= 10: break
    while q:
        name, m, crc, n, o = q.popleft().result(); j = next(it, None)
        if j: q.append(ex.submit(pack, j))
        cd.append((name, m, crc, len(o), n, f.tell() - at)); raw += n
        f.write(struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0x800, m, 0, 0x5d99, crc, len(o), n, len(name), 0) + name); f.write(o)
    c0 = f.tell() - at
    for name, m, crc, z, n, o in cd: f.write(struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, 0x800, m, 0, 0x5d99, crc, z, n, len(name), 0, 0, 0, 0, 0, o) + name)
    f.write(struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(cd), len(cd), f.tell() - at - c0, c0, 0)); size = f.tell() - at
    t = f.tell(); f.write(struct.pack('<qq', at, size) + struct.pack('<qq8s', t, 1, b'TENGPAK1')); total = f.tell()
os.replace(exe + '.tmp', exe)
for p in json.load(open(os.path.join(ROOT, '_release', 'earth', 'manifest.json'), encoding='utf-8'))['packs']:
    a, b = os.path.join(ROOT, '_release', 'earth', p['file']), os.path.join(OUT, p['file'])
    if not os.path.exists(b): os.link(a, b)
print(f'{len(cd)} files, {raw / 1e6:.0f} MB -> T-Flight-Setup.exe {total / 1e6:.0f} MB ({total} bytes)', 'OK for itch.io' if total < 10**9 else 'TOO BIG')
