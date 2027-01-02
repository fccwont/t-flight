# Real paint schemes of the F-16 from the liveries of its FlightGear source (GPL-2.0) -> assets/skins/f16/<scheme>.webp (paint) and
# <scheme>_l.webp (rescue signs at the canopy)
#   python -I tools/gltf/jets/f16_liv.py [scheme ...]
# 'default' (94-0083, the paint inside the model): _dbg/f16/default.png for tools/gltf/jets/f16.mjs
import os, re, sys
import numpy as np
from PIL import Image
L = '_dbg/f16/src/Models/'
SCHEMES = {
    'solo': 'Block30/88-0032', 'ozgur': 'Block30/87-0019', 'kaplan': 'Block50/94-0090', 'f181': 'Block50/07-1005', 'f161': 'Block50/07-1014',
    'zeus': 'Block50/99-1523', 'm335': 'Block50/06-0019', 'm347': 'Block50/93-1075',
    'tb': 'Block50/93-0553', 'venom': 'Block50/94-0047', 'yf': 'Block50/91-0395',
    'ghost': 'Block30/84-1220', 'flanker': 'Block30/86-0271', 'arctic': 'Block30/86-0314', 'wraith': 'Block40/89-2048',
    'pl': 'Block50/03-0058', 'lion': 'Block20/89-0015', 'dream': 'Block20/80-3578_2', 'dark': 'Block20/86-0077',
}
# the greys of the source are too pale: nose and fin -> FS 36270 (124 132 135), below -> FS 36375 (161 169 172), above -> FS 36118
# (80 84 89); white and coloured markings stay
def greys(im):
    a = np.asarray(im).astype(np.float32); h, w = a.shape[:2]; y, x = np.mgrid[0:h, 0:w] / np.array([h, w]).reshape(2, 1, 1); l, sat = a.max(-1), a.max(-1) - a.min(-1)
    top = ((x > 0.64) & (y < 0.37)) | ((x > 0.18) & (y < 0.48) & (y < 0.283 + np.maximum(0, 0.62 - x) * 2.0) & (x < 0.79) & ~((x > 0.37) & (y < 0.105)) & ~((x > 0.49) & ((y < 0.17) | (y > 0.285))))
    own = np.clip((l - 135) / 25, 0, 1) * np.clip((246 - l) / 10, 0, 1) * np.clip((40 - sat) / 15, 0, 1); k = np.where(top, np.array([[[0.72, 0.765, 0.775]]], np.float32).reshape(3, 1, 1), np.array([0.85, 0.885, 0.875], np.float32).reshape(3, 1, 1)).transpose(1, 2, 0)
    dark = np.clip((130 - l) / 10, 0, 1) * np.clip((l - 70) / 15, 0, 1) * np.clip((30 - sat) / 10, 0, 1) * ((x > 0.03) & (x < 0.53) & (y < 0.49)); r = a * (1 + (k - 1) * own[..., None]); return Image.fromarray(np.clip(r * (1 + (np.array([0.9, 0.91, 0.88], np.float32) - 1) * dark[..., None]), 0, 255).astype(np.uint8))
# the pale Aegean camouflage -> FS 36307 / 35237 / 36251, the digital paint a little darker
TONE = {'m335': lambda a: 255 * (a / 255) ** 1.6, 'm347': lambda a: 255 * (a / 255) ** 1.6, 'ozgur': lambda a: a * 0.86}
def find(p):
    if os.path.exists(L + p): return L + p
    for r, _, f in os.walk(L + 'Liveries'):
        if os.path.basename(p) in f: return os.path.join(r, os.path.basename(p))
    raise SystemExit('missing ' + p)
if __name__ == '__main__':
    os.makedirs('assets/skins/f16', exist_ok=True); n = 0
    if len(sys.argv) < 2 or 'default' in sys.argv: greys(Image.open(L + 'Liveries/Block50/94-0083.png').convert('RGB')).save('_dbg/f16/default.png')
    for k, p in SCHEMES.items():
        if len(sys.argv) > 1 and k not in sys.argv[1:]: continue
        s = open(f'{L}Liveries/{p}.xml', encoding='utf-8', errors='replace').read(); pic = lambda t: re.search(rf'<{t}>.*?<texture[^>]*>\s*([^<]*?)\s*<', s, re.S).group(1)
        im = Image.open(find(pic('livery'))).convert('RGB'); lo = Image.open(find(pic('livery-logo'))).convert('RGBA')
        if k in TONE: im = Image.fromarray(np.clip(TONE[k](np.asarray(im).astype(np.float32)), 0, 255).astype(np.uint8))
        if lo.size == (1, 1): lo = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
        for i, end, q in ((im, '', 88), (lo, '_l', 85)):
            f = f'assets/skins/f16/{k}{end}.webp'; i.save(f, 'WEBP', quality=q, method=5); n += os.path.getsize(f)
    print('f16', len(SCHEMES), 'paints', round(n / 1e6, 1), 'MB')
