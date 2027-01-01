# deb.py <program file> <folder for the packages> [version]: the native game as packages for Debian (.deb), without any Debian tool.
# t-flight = the program and what every flight needs, t-flight-aircraft = the aircraft, t-flight-map-west / -east = the map of Turkey, -greece = Greece.
# ONLY=t-flight,...: only these. AIRCRAFT=version: the oldest aircraft package that fits this program (by itself: the one that is made in the same run). Z=-2: how hard xz tries, T=0: its threads (0 = as many as the processor has).
import io, json, os, re, subprocess, sys, tarfile, time, hashlib
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
program, to = sys.argv[1], sys.argv[2]; version = sys.argv[3] if len(sys.argv) > 3 else time.strftime('1.%Y%m%d')
os.makedirs(to, exist_ok=True); only = [w for w in os.environ.get('ONLY', '').split(',') if w]
SHARE = 'usr/share/t-flight/'
fits = os.environ.get('AIRCRAFT', version if not only or 't-flight-aircraft' in only else '')
def tree(folder, want=lambda p: True):
    out = []
    for r, d, f in os.walk(folder):
        d.sort()
        for n in sorted(f):
            p = os.path.join(r, n).replace('\\', '/')
            if want(p): out.append((p, SHARE + p))
    return out
# what every flight needs
SMALL = ['aircraft', 'earth', 'fields', 'fly', 'fonts', 'paints', 'show', 'ui']
base = [(program, 'usr/lib/t-flight/T-Flight'), ('tools/native/linux/t-flight.sh', 'usr/games/t-flight'), ('tools/native/linux/t-flight.desktop', 'usr/share/applications/t-flight.desktop'),
        ('native/data/fonts/icon.png', 'usr/share/icons/hicolor/256x256/apps/t-flight.png'), ('docs/MODEL_SOURCES.md', 'usr/share/doc/t-flight/MODEL_SOURCES.md'), ('CREDITS.md', 'usr/share/doc/t-flight/copyright')]
for d in SMALL: base += tree('native/data/' + d)
base += [('native/data/' + f, SHARE + 'native/data/' + f) for f in ('airports.txt', 'gse.jpg', 'marks.txt', 'navaids.txt', 'places.txt')]
base += [('native/data/packed/' + f, SHARE + 'native/data/packed/' + f) for f in ('ltba.tfc', 'ltba.skip')]
base += [(p, SHARE + p) for p in ('discord.json', 'assets/models/static/gse.bin', 'assets/ui/cover.jpg')] + tree('assets/sounds/voice') + tree('assets/ui/load')
tile = re.compile(r'^[NS]\d\d[EW](\d\d\d)$')
base += tree('scenery/earth', lambda p: not tile.match(p.split('/')[2]))
# pictures outside native/data that a list there names: paints of the parked airliners, paints of the player's aircraft
def named(p):
    names = sorted(set(re.findall(r'assets/[\w/.+-]+', open(p, encoding='utf-8').read()))); gone = [n for n in names if not os.path.exists(n)]
    if gone or not names: sys.exit('%s names files that are not there: %s' % (p, gone[:5]))
    return [(n, SHARE + n) for n in names]
base += named('native/data/fields/list.txt')
for f in sorted(os.listdir('assets/models')):
    if f.endswith('-LICENSE.txt'): base.append(('assets/models/' + f, 'usr/share/doc/t-flight/models/' + f))
aircraft = tree('native/data/packed', lambda p: os.path.basename(p).startswith('ac_')) + named('native/data/paints/list.txt')
tiles = sorted(d for d in os.listdir('scenery/earth') if tile.match(d))
greece = {t for p in json.load(open('scenery/earth/packs.json', encoding='utf-8'))['packs'] if p['id'] == 'yunanistan' for t in p['tiles']}
def map_(want): return [x for d in tiles if want(d, int(tile.match(d).group(1))) for x in tree('scenery/earth/' + d)]
PACKAGES = {
    't-flight': (base, 'amd64', 'libc6 (>= 2.31), libsdl2-2.0-0, libgl1, libgl1-mesa-dri | nvidia-driver-libs, t-flight-aircraft' + (' (>= %s)' % fits if fits else ''), 't-flight-map-west, t-flight-map-east, t-flight-map-greece', 'curl', 'Uçuş simülatörü: program ve ortak veriler'),
    't-flight-aircraft': (aircraft, 'all', '', '', '', 'T-Flight: uçaklar ve kokpitleri'),
    't-flight-map-west': (map_(lambda d, e: d not in greece and e < 33), 'all', '', '', '', 'T-Flight: Türkiye haritası, batı'),
    't-flight-map-east': (map_(lambda d, e: d not in greece and e >= 33), 'all', '', '', '', 'T-Flight: Türkiye haritası, doğu'),
    't-flight-map-greece': (map_(lambda d, e: d in greece), 'all', '', '', '', 'T-Flight: Yunanistan haritası')}
def entry(t, name, size, mode, kind=tarfile.REGTYPE):
    i = tarfile.TarInfo('./' + name); i.size = size; i.mode = mode; i.type = kind; i.mtime = stamp; i.uname = i.gname = 'root'; return i
stamp = int(time.time())
for name, (files, arch, needs, wants, hints, about) in PACKAGES.items():
    if only and name not in only: continue
    t0 = time.time(); out = os.path.join(to, '%s_%s_%s.deb' % (name, version, arch)); part = out + '.data'
    whole = 0; sums = []
    with open(part, 'wb') as f:
        x = subprocess.Popen(['xz', '-T' + os.environ.get('T', '0'), '-0' if 'map' in name else os.environ.get('Z', '-2'), '-c'], stdin=subprocess.PIPE, stdout=f)
        t = tarfile.open(fileobj=x.stdin, mode='w|', format=tarfile.GNU_FORMAT, bufsize=1 << 20); seen = set()
        for src, dst in sorted(files, key=lambda p: p[1]):
            at = ''
            for d in dst.split('/')[:-1]:
                at += d + '/'
                if at not in seen: seen.add(at); t.addfile(entry(t, at, 0, 0o755, tarfile.DIRTYPE))
            n = os.path.getsize(src); mode = 0o755 if dst in ('usr/lib/t-flight/T-Flight', 'usr/games/t-flight') else 0o644; whole += n
            if dst == 'usr/games/t-flight' or dst.endswith('.desktop'):
                b = open(src, 'rb').read().replace(b'\r\n', b'\n'); t.addfile(entry(t, dst, len(b), mode), io.BytesIO(b))
            else:
                with open(src, 'rb') as g: t.addfile(entry(t, dst, n, mode), g)
        t.close(); x.stdin.close()
        if x.wait(): sys.exit('xz failed')
    c = 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: T-Flight <t-flight@localhost>\nInstalled-Size: %d\n' % (name, version, arch, whole // 1024)
    for k, v in (('Depends', needs), ('Recommends', wants), ('Suggests', hints)):
        if v: c += '%s: %s\n' % (k, v)
    c += 'Section: games\nPriority: optional\nDescription: %s\n' % about
    b = io.BytesIO(); t = tarfile.open(fileobj=b, mode='w', format=tarfile.GNU_FORMAT)
    c = c.encode('utf-8'); t.addfile(entry(t, 'control', len(c), 0o644), io.BytesIO(c)); t.close()
    control = subprocess.run(['xz', '-c'], input=b.getvalue(), stdout=subprocess.PIPE, check=True).stdout
    n = os.path.getsize(part)
    if n > 9_999_999_999: sys.exit('too large for a .deb')
    head = lambda s, k: ('%-16s%-12d%-6d%-6d%-8s%-10d`\n' % (s, stamp, 0, 0, '100644', k)).encode()
    with open(out, 'wb') as f:
        f.write(b'!<arch>\n' + head('debian-binary', 4) + b'2.0\n' + head('control.tar.xz', len(control)) + control + (b'\n' if len(control) & 1 else b'') + head('data.tar.xz', n))
        with open(part, 'rb') as g:
            while True:
                x = g.read(1 << 22)
                if not x: break
                f.write(x)
        if n & 1: f.write(b'\n')
    os.remove(part)
    print('%-20s %5d files, %7.1f MB -> %7.1f MB, %.0f s' % (name, len(files), whole / 1e6, os.path.getsize(out) / 1e6, time.time() - t0), flush=True)
