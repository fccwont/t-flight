# Cuts lettering, lamp captions, placards and gauge faces out of their big sheets and packs them into two atlases:
#   LETTER  white lettering, coverage only (BC4)      COLOUR  everything with colours (BC3)
#   python -I pack_c17x_atlas.py <dir with *.PNG.DDS> <work dir with islands.json>    -> atlas.json, LETTER.bin/.json, COLOUR.bin/.json
import sys, os, io, json, struct
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bcenc import blocks, bc4, bc1, half, bleed
Image.MAX_IMAGE_PIXELS = None
TEX, WORK = sys.argv[1], sys.argv[2]
OVER = 2.0      # texels per screen pixel at the normal field of view (margin for zooming in)
GUT = 3         # gutter in atlas pixels
isl = json.load(open(os.path.join(WORK, 'islands.json')))

def sheet(name, want):
    b = open(os.path.join(TEX, name + '.PNG.DDS'), 'rb').read(); h, w = struct.unpack('<II', b[12:20]); cc = b[84:88]; hd = 148 if cc == b'DX10' else 128; bb = 8 if cc == b'DXT1' else 16; o = hd; W, H = w, h
    while W // 2 >= want or W > 8200: o += max(1, (W + 3) // 4) * max(1, (H + 3) // 4) * bb; W //= 2; H //= 2
    n = ((W + 3) // 4) * ((H + 3) // 4) * bb; q = bytearray(b[:hd]); W4, H4 = (W + 3) // 4 * 4, (H + 3) // 4 * 4; q[12:20] = struct.pack('<II', H4, W4); q[28:32] = struct.pack('<I', 1)
    return Image.open(io.BytesIO(bytes(q) + b[o:o + n])).convert('RGBA'), W, H, w

# same cut-out used many times (OFF, ON, ...): one place in the atlas
uniq, ref = {}, []
for i, s in enumerate(isl):
    b = s['b']; fx, fy = np.floor(b[0] + 1e-4), np.floor(b[1] + 1e-4); k = (s['tex'], s['mat'] == 'Cpit_Gauges', round((b[0] - fx) * 8192), round((b[1] - fy) * 8192), round((b[2] - fx) * 8192), round((b[3] - fy) * 8192))
    u = uniq.setdefault(k, {'tex': s['tex'], 'em': s['em'] if s['mat'] == 'Decal Korry' else None, 'g': k[1], 'b': [b[0] - fx, b[1] - fy, b[2] - fx, b[3] - fy], 'px': 0}); u['px'] = max(u['px'], min(s['px'], 20000)); ref.append(k)
cuts = {'L': [], 'C': []}
for tex in sorted({u['tex'] for u in uniq.values()}):
    U = [u for u in uniq.values() if u['tex'] == tex]; im, W, H, full = sheet(tex, min(8192, float(np.percentile([u['px'] for u in U], 97)) * OVER)); print(tex, full, '-> level', W, 'pieces', len(U)); E = sheet(U[0]['em'], W)[0] if U[0]['em'] else None  # (lamp captions: the lit text is only in the emissive sheet)
    if E is not None and E.size != im.size: E = E.resize(im.size, Image.BOX)
    for u in U:
        b = u['b']; s = min(1.0, max(u['px'], 64) * OVER / W); x0, y0, x1, y1 = b[0] * W, b[1] * H, b[2] * W, b[3] * H; w, h = max(2, int(np.ceil((x1 - x0) * s))), max(2, int(np.ceil((y1 - y0) * s)))
        lim = 2000; k = min(1, lim / max(w, h)); w, h = max(2, int(w * k)), max(2, int(h * k)); sx, sy = (x1 - x0) / w or 1, (y1 - y0) / h or 1
        bx = (x0 - GUT * sx, y0 - GUT * sy, x1 + GUT * sx, y1 + GUT * sy); p0, q0, p1, q1 = int(np.floor(bx[0])) - 2, int(np.floor(bx[1])) - 2, int(np.ceil(bx[2])) + 3, int(np.ceil(bx[3])) + 3
        a = np.asarray(im.crop((p0, q0, p1, q1)), np.float32) / 255; al = a[..., 3:] if not u['g'] else np.ones_like(a[..., 3:]); a = np.concatenate([a[..., :3] * al, al], 2)
        if E is not None: e = np.asarray(E.crop((p0, q0, p1, q1)), np.float32)[..., :3] / 255; ea = e.max(2, keepdims=True); a = np.where(ea >= a[..., 3:], np.concatenate([e, ea], 2), a)
        R = [np.asarray(Image.fromarray(a[..., c]).resize((w + 2 * GUT, h + 2 * GUT), Image.LANCZOS if sx > 1.02 else Image.BICUBIC, box=(bx[0] - p0, bx[1] - q0, bx[2] - p0, bx[3] - q0))) for c in range(4)]; r = np.clip(np.stack(R, 2), 0, 1)
        m = r[..., 3] > 0.6; m = m if m.any() else r[..., 3] > 0.2; col = r[..., :3][m] / r[..., 3:][m] if m.any() else np.zeros((1, 3)); white = m.any() and (col.min(1) < 0.55).mean() < 0.06 and not u['g']
        u['a'] = 'L' if white else 'C'; u['im'] = r; u['w'], u['h'] = w, h; cuts[u['a']].append(u)
    im.close()

def pack(L, n):  # skyline, tallest first
    sky = [(0, 0, n)]; L.sort(key=lambda u: (-u['im'].shape[0], -u['im'].shape[1])); top = 0
    for u in L:
        h, w = u['im'].shape[:2]; best = None
        for i in range(len(sky)):
            x = sky[i][0]
            if x + w > n: break
            y, j, left = 0, i, w
            while left > 0: y = max(y, sky[j][1]); left -= sky[j][2]; j += 1
            if best is None or y + h < best[0]: best = (y + h, x, y)
        if best is None or best[0] > n: return None
        _, x, y = best; u['x'], u['y'] = x, y; top = max(top, y + h); new = []
        for sx, sy, sw in sky:
            if sx + sw <= x or sx >= x + w: new.append((sx, sy, sw)); continue
            if sx < x: new.append((sx, sy, x - sx))
            if sx + sw > x + w: new.append((x + w, sy, sx + sw - x - w))
        new.append((x, y + h, w)); new.sort(); sky = []
        for s in new:
            if sky and sky[-1][1] == s[1] and sky[-1][0] + sky[-1][2] == s[0]: sky[-1] = (sky[-1][0], s[1], sky[-1][2] + s[2])
            else: sky.append(s)
    return top

for kind, name, sizes in (('L', 'LETTER', (1024, 2048, 4096)), ('C', 'COLOUR', (1024, 2048, 4096))):
    L = cuts[kind]
    for n in sizes:
        top = pack(L, n)
        if top is not None: break
    else: raise SystemExit(f'{name}: does not fit')
    A = np.zeros((n, n, 1 if kind == 'L' else 4), np.float32)
    for u in L:
        r = u['im']; h, w = r.shape[:2]; A[u['y']:u['y'] + h, u['x']:u['x'] + w] = r[..., 3:] if kind == 'L' else r; u['n'] = n
    print(name, n, 'filled to', top, 'pieces', len(L)); out, lev = [], []; a = A
    prev = (a if kind == 'L' else a[..., :3] + (1 - a[..., 3:]) * 0.35).repeat(3 if kind == 'L' else 1, 2); Image.fromarray((np.clip(prev, 0, 1) * 255).astype(np.uint8)).resize((1400, 1400), Image.BOX if n > 1400 else Image.BICUBIC).save(os.path.join(WORK, name + '.png'))
    k = 0
    while True:
        s = a.shape[0]; q = a if s >= 4 else np.pad(a, ((0, 4 - s), (0, 4 - s), (0, 0)), 'edge')
        if kind == 'L': d = bc4(np.clip(blocks(q)[..., 0] * (1 + 0.12 * min(k, 3)), 0, 1) * 255)
        else: al = q[..., 3:]; c = bleed(q) if s >= 8 else q[..., :3] / np.maximum(al, 1e-4); b = blocks(np.concatenate([np.clip(c, 0, 1), al], 2)); d = np.concatenate([bc4(b[..., 3] * 255), bc1(b[..., :3] * 255, b[..., 3])], 1)
        out.append(d.tobytes()); lev.append([s, s, len(out[-1])]); k += 1
        if s == 1: break
        a = half(a)
    open(os.path.join(WORK, name + '.bin'), 'wb').write(b''.join(out)); json.dump({'f': 139 if kind == 'L' else 137, 'levels': lev}, open(os.path.join(WORK, name + '.json'), 'w'))
res = []
for s, k in zip(isl, ref):
    u = uniq[k]; n = u['n']; b = u['b']; res.append({'a': u['a'], 'r': [(u['x'] + GUT) / n, (u['y'] + GUT) / n, u['w'] / n / max(1e-9, b[2] - b[0]), u['h'] / n / max(1e-9, b[3] - b[1])]})
json.dump(res, open(os.path.join(WORK, 'atlas.json'), 'w')); print('atlas ok', len(res))
