# Real paint schemes of the A-10 from the liveries of its FlightGear source (GPL-2.0) -> assets/skins/a10/<scheme>[_d].webp
#   python -I tools/gltf/jets/a10_liv.py [scheme ...]
import os, sys
import numpy as np
from PIL import Image
L = '_dbg/a10/src/Models/Liveries/'; B = L + 'Liveries2048/'
SCHEMES = {'mi': (B + 'MI-testLarge.png', B + 'MI-detailLarge.png'), 'el': (B + '76TFSLarge.png', L + 'default-detail.png'), 'wr': (B + '510TFSLarge.png', L + 'default-detail.png')}
# 'European One' (Lizard) is painted much too pale in the source: its three tones -> dark grey FS 36081, dark green FS 34092, medium
# green FS 34102, a little faded; wear and panel lines stay, white and coloured markings too
TONES = [((117, 120, 118), (72, 77, 80)), ((122, 133, 95), (58, 76, 60)), ((130, 125, 80), (87, 95, 66))]
def lizard(im):
    a = np.asarray(im).astype(np.float32); u, v = a[..., 0] - a[..., 1], a[..., 1] - a[..., 2]; w = []
    for c, _ in TONES: w.append(np.exp(-((u - (c[0] - c[1])) ** 2 + (v - (c[1] - c[2])) ** 2) / (2 * 9.0 ** 2)) + 1e-9)
    s = sum(w); k = sum(x[..., None] / s[..., None] * (np.array(t, np.float32) / np.array(c, np.float32)) for x, (c, t) in zip(w, TONES))
    light, vivid = a.max(-1), a.max(-1) - a.min(-1); own = np.clip((205 - light) / 40, 0, 1) * np.clip((95 - vivid) / 30, 0, 1)
    return Image.fromarray(np.clip(a * (1 + (k - 1) * own[..., None]), 0, 255).astype(np.uint8))
def pylons(im):                                                       # they wear the grey of the aircraft
    a = np.asarray(im).astype(np.float32); h, w = a.shape[:2]; y, x = np.mgrid[0:h, 0:w] / np.array([h, w]).reshape(2, 1, 1); own = ((x > 0.147) & (x < 0.623) & (y > 0.032) & (y < 0.342)) & ~((x < 0.18) & (y > 0.24) & (y < 0.3)) & ~((x > 0.27) & (y > 0.253) & (y < 0.288))
    return Image.fromarray(np.where(own[..., None], a * np.array([0.37, 0.4, 0.43]), a).astype(np.uint8))
if __name__ == '__main__':
    os.makedirs('assets/skins/a10', exist_ok=True); n = 0
    for k, (paint, detail) in SCHEMES.items():
        if len(sys.argv) > 1 and k not in sys.argv[1:]: continue
        for src, end in ((paint, ''), (detail, '_d')):
            f = f'assets/skins/a10/{k}{end}.webp'; im = Image.open(src).convert('RGB'); im = im if k == 'mi' else pylons(im) if end else lizard(im); im.save(f, 'WEBP', quality=90, method=5); n += os.path.getsize(f)
    print('a10', round(n / 1e6, 1), 'MB')
