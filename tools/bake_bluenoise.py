# assets/textures/bluenoise64.png: 64x64 tileable blue noise (void and cluster), used to spread the sample points of the clouds
import os, numpy as np
from PIL import Image
N, S = 64, 1.9
f = np.minimum(np.arange(N), N - np.arange(N)); K = np.exp(-(f[:, None] ** 2 + f[None] ** 2) / (2 * S * S))
roll = lambda i: np.roll(np.roll(K, i // N, 0), i % N, 1)
rg = np.random.default_rng(3); on = np.zeros(N * N, bool); on[rg.choice(N * N, N * N // 10, False)] = True
E = sum(roll(i) for i in np.flatnonzero(on)).ravel()
while True:  # even out the first points
    a = np.flatnonzero(on)[np.argmax(E[on])]; on[a] = False; E -= roll(a).ravel()
    b = np.flatnonzero(~on)[np.argmin(E[~on])]; on[b] = True; E += roll(b).ravel()
    if a == b: break
rank = np.zeros(N * N, int); n1 = int(on.sum()); o, e = on.copy(), E.copy()
for r in range(n1 - 1, -1, -1):
    a = np.flatnonzero(o)[np.argmax(e[o])]; rank[a] = r; o[a] = False; e -= roll(a).ravel()
o, e = on.copy(), E.copy()
for r in range(n1, N * N):
    b = np.flatnonzero(~o)[np.argmin(e[~o])]; rank[b] = r; o[b] = True; e += roll(b).ravel()
Image.fromarray(((rank.reshape(N, N) + 0.5) * 256 / (N * N)).astype(np.uint8)).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures', 'bluenoise64.png'), optimize=True)
print('ok')
