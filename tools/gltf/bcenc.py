# Block compression for the texture sheets of the cockpit packers (BC1, BC3, BC4, BC5 with numpy)
import struct
import numpy as np

def blocks(a): h, w = a.shape[:2]; return a.reshape(h // 4, 4, w // 4, 4, -1).swapaxes(1, 2).reshape(h // 4 * (w // 4), 16, -1)
def bc4(v):  # (n, 16) 0..255 -> 8 bytes
    v = v.astype(np.float32); hi, lo = np.round(v.max(1)).astype(int), np.round(v.min(1)).astype(int); d = np.maximum(hi - lo, 1); k = np.clip(np.round((v - lo[:, None]) / d[:, None] * 7), 0, 7).astype(np.uint64)
    ix = np.where(k == 7, 0, np.where(k == 0, 1, 8 - k)).astype(np.uint64); ix[hi == lo] = 0; bits = np.zeros(len(v), np.uint64)
    for i in range(16): bits |= ix[:, i] << np.uint64(3 * i)
    o = np.zeros((len(v), 8), np.uint8); o[:, 0] = hi; o[:, 1] = lo
    for i in range(6): o[:, 2 + i] = (bits >> np.uint64(8 * i)) & np.uint64(255)
    return o
def bc1(c, wt):  # (n, 16, 3) 0..255, weights (n, 16) -> 8 bytes, four-colour mode
    wt = np.maximum(wt, 1e-3)[..., None]; m = (c * wt).sum(1) / wt.sum(1); d = c - m[:, None]; cov = np.einsum('nki,nkj,nk->nij', d, d, wt[..., 0]); ax = np.ones((len(c), 3), np.float32)
    for _ in range(6): ax = np.einsum('nij,nj->ni', cov, ax) + 1e-6; ax /= np.linalg.norm(ax, axis=1, keepdims=True) + 1e-9
    t = np.einsum('nki,ni->nk', d, ax); t = np.where(wt[..., 0] > 0.02, t, 0); e0, e1 = m + ax * t.max(1)[:, None], m + ax * t.min(1)[:, None]
    q = lambda e: np.stack([np.clip(np.round(e[:, 0] / 255 * 31), 0, 31), np.clip(np.round(e[:, 1] / 255 * 63), 0, 63), np.clip(np.round(e[:, 2] / 255 * 31), 0, 31)], 1).astype(int); a, b = q(e0), q(e1)
    A, B = (a[:, 0] << 11) | (a[:, 1] << 5) | a[:, 2], (b[:, 0] << 11) | (b[:, 1] << 5) | b[:, 2]; sw = A < B; A, B = np.where(sw, B, A), np.where(sw, A, B); a, b = np.where(sw[:, None], b, a), np.where(sw[:, None], a, b)
    x = lambda q: np.stack([(q[:, 0] << 3) | (q[:, 0] >> 2), (q[:, 1] << 2) | (q[:, 1] >> 4), (q[:, 2] << 3) | (q[:, 2] >> 2)], 1).astype(np.float32); p, r = x(a), x(b); P = np.stack([p, r, (2 * p + r) / 3, (p + 2 * r) / 3], 1)
    ix = ((c[:, :, None] - P[:, None]) ** 2).sum(3).argmin(2).astype(np.uint32); bits = np.zeros(len(c), np.uint32)
    for i in range(16): bits |= ix[:, i] << np.uint32(2 * i)
    o = np.zeros((len(c), 8), np.uint8); o[:, 0], o[:, 1], o[:, 2], o[:, 3] = A & 255, A >> 8, B & 255, B >> 8
    for i in range(4): o[:, 4 + i] = (bits >> np.uint32(8 * i)) & 255
    return o
def half(a): h, w = a.shape[:2]; return a.reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3)) if min(h, w) > 1 else a
def bleed(a):  # colour of see-through texels: taken from the coarser levels
    P = [a]
    while P[-1].shape[0] > 4: P.append(half(P[-1]))
    c = P[-1][..., :3] / np.maximum(P[-1][..., 3:], 1e-4)
    for q in P[-2::-1]: c = c.repeat(2, 0).repeat(2, 1); k = np.clip(q[..., 3:] * 8, 0, 1); c = c * (1 - k) + q[..., :3] / np.maximum(q[..., 3:], 1e-4) * k
    return np.clip(c, 0, 1)

def mips(a):  # float image (square or not) down to 1 x 1
    L = [a]
    while max(L[-1].shape[:2]) > 1:
        x = L[-1]; h, w = x.shape[:2]
        if h > 1 and w > 1: x = half(x)
        elif w > 1: x = x.reshape(h, w // 2, 2, -1).mean(2)
        else: x = x.reshape(h // 2, 2, w, -1).mean(1)
        L.append(x)
    return L
def pad4(a): h, w = a.shape[:2]; return np.pad(a, ((0, max(0, 4 - h)), (0, max(0, 4 - w)), (0, 0)), 'edge')
def dds(path, a, cc):  # a: 0..1 (DXT1 rgb, DXT5 rgba) or -1..1 (BC5S, x and y); written with all mip levels
    h, w = a.shape[:2]; out = []; L = mips(a)
    for x in L:
        b = blocks(pad4(x))
        if cc == b'DXT1': out.append(bc1(np.clip(b[..., :3], 0, 1) * 255, np.ones(b.shape[:2], np.float32)))
        elif cc == b'DXT5': out.append(np.concatenate([bc4(np.clip(b[..., 3], 0, 1) * 255), bc1(np.clip(b[..., :3], 0, 1) * 255, b[..., 3])], 1))
        else: # signed: the coder works on 0..255, the end points are moved to -127..127 afterwards
            q = [bc4(np.clip(b[..., c] * 127 + 128, 1, 255)) for c in (0, 1)]
            for o in q: o[:, 0] ^= 128; o[:, 1] ^= 128
            out.append(np.concatenate(q, 1))
    hd = bytearray(128); hd[:4] = b'DDS '; struct.pack_into('<7I', hd, 4, 124, 0x2100F, h, w, out[0].size, 0, len(L)); struct.pack_into('<2I4s', hd, 76, 32, 4, cc); struct.pack_into('<I', hd, 108, 0x401008)
    open(path, 'wb').write(bytes(hd) + b''.join(o.tobytes() for o in out))
