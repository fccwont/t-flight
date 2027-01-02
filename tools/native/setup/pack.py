# pack.py <setup.exe> [--map=marmara,guneydogu-anadolu] [--src=folder] : the native game for Windows as one program that installs it (setup.cs).
# The list of files is the one of ../portable.py; the other regions are separate files (node tools/earth/pack_regions.mjs --join ...), which the setup
# finds beside itself or in the downloads folder. GitHub takes files below 2 GB (2147483648 bytes).
# Behind the program: blocks of 16 MB (raw LZMA, or as they are when that gains nothing), the list (also LZMA), 32 bytes at the end. CACHE=folder keeps
# packed blocks for the next time. JOBS=4: this many at a time, about 230 MB of memory each.
import concurrent.futures as cf, hashlib, io, json, lzma, os, runpy, struct, subprocess, sys, time, zlib
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(os.path.join(here, '..', '..', '..'))
option = lambda n, other: next((a[len(n) + 3:] for a in sys.argv if a.startswith('--%s=' % n)), other)
out, maps, src = os.path.abspath(sys.argv[1]), option('map', 'marmara,guneydogu-anadolu'), option('src', ''); CACHE = os.environ.get('CACHE', ''); JOBS = int(os.environ.get('JOBS', '4'))
BLOCK = 1 << 24; HOW = [{'id': lzma.FILTER_LZMA1, 'preset': 5, 'dict_size': BLOCK}]; LIMIT = 2147483647
squeeze = lambda b: lzma.compress(b, format=lzma.FORMAT_RAW, filters=HOW)
os.makedirs(os.path.dirname(out), exist_ok=True); [os.makedirs(d, exist_ok=True) for d in [CACHE] if d]

# the program
from PIL import Image
build = os.path.join(os.path.dirname(out), 'setup-build'); os.makedirs(build, exist_ok=True)
Image.open('assets/ui/load/f14.jpg').convert('RGB').crop((0, 196, 1600, 196 + 529)).resize((1440, 476), Image.LANCZOS).save(build + '/head.jpg', quality=90)
run = subprocess.run([os.environ.get('SystemRoot', r'C:\Windows') + r'\Microsoft.NET\Framework64\v4.0.30319\csc.exe', '/nologo', '/unsafe', '/optimize+', '/platform:x64', '/target:winexe', '/codepage:65001',
    '/win32icon:' + os.path.abspath('tools/app/Launcher/app.ico'), '/win32manifest:' + os.path.join(here, 'setup.manifest'), '/resource:' + os.path.abspath(build + '/head.jpg') + ',head', '/out:' + os.path.abspath(build + '/stub.exe'),
    '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', os.path.join(here, 'setup.cs'), os.path.join(here, 'lzma.cs')], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
print(run.stdout.decode('cp1254', 'replace').strip() or 'setup program built', flush=True)
if run.returncode: sys.exit(1)
stub = open(build + '/stub.exe', 'rb').read()
if option('stub', ''): sys.exit(0)

# the files
os.environ['LISTONLY'] = '1'; argv = sys.argv; sys.argv = ['portable.py', os.path.join(build, 'x.zip'), '--map=' + maps]
d = runpy.run_path('tools/native/portable.py'); files = {}; sys.argv = argv
for p, name in d['files']: files.setdefault(name, p)
if src:
    for n in [n for n in files if n.startswith('native/src/')]: del files[n]
    files.update({'native/src/' + n: os.path.join(src, n) for n in sorted(os.listdir(src)) if n.endswith('.rpp') and n not in ('next.rpp',) and not n.startswith('tryit')})
few = int(option('few', '0'))                                       # a small one for tests: only every n-th file
if few: files = {n: p for i, (n, p) in enumerate(sorted(files.items())) if i % few == 0 or n == 'T-Flight.exe'}
READ = '''T-Flight R++ (Windows 10/11, 64 bit)

Oyunu masaüstündeki "T-Flight R++" simgesi ya da bu klasördeki T-Flight.exe açar.

Oyun açılmazsa T-Flight-OpenGL.exe dosyasını dene. O da açılmazsa bilgisayarın ekran kartı
bu oyun için eski demektir (Vulkan 1.3 ya da OpenGL 4.6 gerekir). Sebebi
native/data/cache/log.txt dosyasında yazar.

Harita eklemek: T-Flight-Earth-....zip dosyasını kurulum dosyasının yanına ya da İndirilenler
klasörüne koy, kurulumu yeniden çalıştır. Yalnız eksikleri ekler.

Silmek: bu klasörü ve masaüstündeki simgeyi sil. Başka bir yere bir şey yazılmadı.
Ayarların native/data/cache klasöründe durur.

Oyunun R++ kodu: native/src klasöründe.
Kullanılan modellerin sahipleri ve lisansları: CREDITS.md ve docs/MODEL_SOURCES.md.
'''
texts = {'OKU.txt': READ.replace('\n', '\r\n').encode('utf-8-sig')}
for p in d['packs']: texts['scenery/earth/packs/%s.json' % p['id']] = json.dumps({'id': p['id'], 'name': p['name'], 'version': 1, 'tiles': p['tiles'], 'bytes': p['bytes'], 'date': time.strftime('%Y-%m-%d')}, ensure_ascii=False, indent=1).encode()
LARGE = 4 << 20                                                     # a file of this size begins a block of its own, and so does what follows it: blocks that were kept stay good when another file changes
PACKED = ('.gz', '.jpg', '.jpeg', '.png', '.webp', '.ogg', '.mp3')
kind = lambda n: (n.lower().endswith(PACKED), os.path.splitext(n)[1].lower(), n.lower())
names = sorted(list(files) + list(texts), key=kind); assert len({n.lower() for n in names}) == len(names)
t0 = time.time(); blocks = []; items = []; whole = 0
def pack(raw, stored):
    c = zlib.crc32(raw)
    if stored: return raw, c, 0
    keep = os.path.join(CACHE, hashlib.sha256(raw).hexdigest()) if CACHE else ''
    if keep and os.path.exists(keep): z = open(keep, 'rb').read()
    else:
        z = squeeze(raw)
        if keep: open(keep + '.part', 'wb').write(z); os.replace(keep + '.part', keep)
    return (z, c, 1) if len(z) < .97 * len(raw) else (raw, c, 0)
with open(out + '.part', 'wb') as f, cf.ThreadPoolExecutor(JOBS) as pool:
    f.write(stub); f.write(bytes(-len(stub) % 4096)); waiting = []; now = bytearray(); last = None; said = 0
    def write(all_=False):
        global said
        while waiting and (all_ or len(waiting) > JOBS * 2):
            n, job = waiting.pop(0); z, c, how = job.result(); blocks.append(struct.pack('<qiiIi', f.tell(), len(z), n, c, how)); f.write(z)
            if time.time() - said > 15: said = time.time(); print('%4.0f s: %.0f MB read, %.0f MB written' % (time.time() - t0, whole / 1e6, f.tell() / 1e6), flush=True)
    made = 0; before = 0
    def close():
        global now, made
        if now: waiting.append((len(now), pool.submit(pack, bytes(now), last))); made += 1; now = bytearray(); write()
    for n in names:
        stored = kind(n)[0]; size = len(texts[n]) if n in texts else os.path.getsize(files[n])
        if stored != last or len(now) >= BLOCK or not stored and max(size, before) >= LARGE: close()
        last = stored; before = size; items.append((n.encode(), size, made, len(now))); whole += size; got = 0
        with io.BytesIO(texts[n]) if n in texts else open(files[n], 'rb') as g:
            while True:
                b = g.read(BLOCK - len(now))
                if not b: break
                now += b; got += len(b)
                if len(now) >= BLOCK and got < size: close()
        if got != size: sys.exit('changed while it was read: ' + n)
    if not now: now += b'\0'                                         # (a file without contents at the very end also needs a block)
    close(); write(True)
    list_ = struct.pack('<i', len(blocks)) + b''.join(blocks) + struct.pack('<i', len(items)) + b''.join(struct.pack('<H', len(n)) + n + struct.pack('<qii', s, b, a) for n, s, b, a in items)
    at = f.tell(); z = squeeze(list_); f.write(z); f.write(struct.pack('<qiiII8s', at, len(z), len(list_), zlib.crc32(list_), 1, b'TFSETUP1'))
os.replace(out + '.part', out); size = os.path.getsize(out)
print('%s: %d files, %d blocks, %.0f MB -> %d bytes (%.0f MB), %.0f s%s' % (out, len(items), len(blocks), whole / 1e6, size, size / 1e6, time.time() - t0, '' if size <= LIMIT else '  TOO BIG FOR GITHUB by %.0f MB' % ((size - LIMIT) / 1e6)), flush=True)
