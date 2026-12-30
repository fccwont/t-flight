# data.py <folder with the .deb files, or .deb files> [--force]: takes the native game's large data (aircraft, map, models) out of the
# Debian packages of the release and puts it into this working copy. Works on every system that has Python 3; nothing is installed.
import io, lzma, os, sys, tarfile, time
root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
force = '--force' in sys.argv; names = [a for a in sys.argv[1:] if not a.startswith('--')]
if not names: sys.exit('usage: python tools/native/data.py <folder with t-flight*.deb> [--force]')
files = []
for a in names: files += sorted(os.path.join(a, f) for f in os.listdir(a) if f.endswith('.deb')) if os.path.isdir(a) else [a]
if not files: sys.exit('no .deb files there')
SHARE = 'usr/share/t-flight/'

class Part(io.RawIOBase):                  # a piece of a file, read like a file of its own
    def __init__(self, f, at, size): self.f, self.left = f, size; f.seek(at)
    def readable(self): return True
    def readinto(self, b):
        x = self.f.read(min(len(b), self.left)); b[:len(x)] = x; self.left -= len(x); return len(x)

def member(f, want):                       # a .deb is an "ar" file: 60 bytes of head in front of every member
    if f.read(8) != b'!<arch>\n': sys.exit(f.name + ' is not a .deb file')
    at = 8
    while True:
        f.seek(at); h = f.read(60)
        if len(h) < 60: sys.exit(f.name + ' is not complete')
        n = int(h[48:58])
        if h[:16].decode().strip().rstrip('/').startswith(want): return at + 60, n
        at += 60 + n + (n & 1)

for name in files:
    t0 = time.time(); new = kept = 0; size = 0
    with open(name, 'rb') as f:
        at, n = member(f, 'data.tar.xz')
        with lzma.open(io.BufferedReader(Part(f, at, n), 1 << 20)) as x, tarfile.open(fileobj=x, mode='r|') as t:
            for i in t:
                p = i.name[2:] if i.name.startswith('./') else i.name
                if not i.isfile() or not p.startswith(SHARE): continue
                p = p[len(SHARE):]; to = os.path.abspath(os.path.join(root, p))
                if not to.startswith(root + os.sep): sys.exit('strange path in ' + name)
                if not force and os.path.exists(to) and os.path.getsize(to) == i.size: kept += 1; continue
                os.makedirs(os.path.dirname(to), exist_ok=True); g = t.extractfile(i)
                with open(to + '.part', 'wb') as o:
                    while True:
                        b = g.read(1 << 20)
                        if not b: break
                        o.write(b)
                os.replace(to + '.part', to); new += 1; size += i.size
    print('%s: %d files written (%.0f MB), %d were there already, %.0f s' % (os.path.basename(name), new, size / 1e6, kept, time.time() - t0), flush=True)
