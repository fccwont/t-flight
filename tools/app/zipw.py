# Zip writer for the packages: compresses in several threads, keeps pictures and archives as they are, sets the Unix rights
# (a start script for the Mac must stay executable). Below 4 GB and 65535 files.
import struct, zlib
from collections import deque
from concurrent.futures import ThreadPoolExecutor
STORE = ('.jpg', '.jpeg', '.png', '.webp', '.zip', '.gz')


def _pack(e):
    name, src, mode = e
    if isinstance(src, bytes): b = src
    else:
        with open(src, 'rb') as f: b = f.read()
    crc = zlib.crc32(b); m = 0; o = b
    if not name.lower().endswith(STORE):
        c = zlib.compressobj(7, zlib.DEFLATED, -15); o = c.compress(b) + c.flush(); m = 8
        if len(o) >= len(b): m, o = 0, b
    return name.encode('utf-8'), m, crc, len(b), o, mode


def write(f, entries, workers=5):
    """entries: (name in the zip, path or bytes, Unix mode). f stands where the zip begins. Returns (size, bytes unpacked)."""
    at = f.tell(); cd = []; q = deque(); it = iter(entries); raw = 0
    with ThreadPoolExecutor(workers) as ex:
        for e in it:
            q.append(ex.submit(_pack, e))
            if len(q) >= workers * 2: break
        while q:
            name, m, crc, n, o, mode = q.popleft().result(); e = next(it, None)
            if e: q.append(ex.submit(_pack, e))
            cd.append((name, m, crc, len(o), n, f.tell() - at, mode)); raw += n
            f.write(struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0x800, m, 0, 0x5d99, crc, len(o), n, len(name), 0) + name); f.write(o)
    c0 = f.tell() - at
    for name, m, crc, z, n, o, mode in cd: f.write(struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 3 << 8 | 20, 20, 0x800, m, 0, 0x5d99, crc, z, n, len(name), 0, 0, 0, 0, (0o100000 | mode) << 16, o) + name)
    f.write(struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(cd), len(cd), f.tell() - at - c0, c0, 0)); size = f.tell() - at
    assert size < 2**32 and len(cd) < 65536, 'too big for a plain zip'
    return size, raw
