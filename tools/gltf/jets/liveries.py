# Real paint schemes of the new fighters from their FlightGear liveries -> assets/skins/<id>/<scheme>[_part].webp
#   python -I tools/gltf/jets/liveries.py f15|f14
import os, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
F15 = {'cr': 'livery.AF77-157', 'is': 'livery.AF80-0050', 'ff': 'livery.AF83-0026', 'ak': 'livery.AF83-0023', 'zz': 'livery.AF85-0095', 'ln': 'livery.AF84-0044', 'sp': 'livery.AF84-0044 52FW', 'mo': 'livery.AF86-0157', 'hh': 'livery.AF83-140', 'ma': 'livery.AF83-0018',
       'ca': 'livery.144FW84-0014', 'sl': 'livery.AF80-0033', 'ty': 'livery.AF81-0048', 'ot': 'livery.AF84-0012', 'wa': 'livery.WA83-0014', 'agr': 'livery.AF78-538 Aggressor Desert', 'nasa': 'livery.nasa'}
def save(src, dst, size=2048, q=88):
    im = Image.open(src).convert('RGB')
    if max(im.size) > size: im.thumbnail((size, size), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst), exist_ok=True); im.save(dst, 'WEBP', quality=q, method=5); return os.path.getsize(dst)
if __name__ == '__main__':
    k = sys.argv[1]; n = 0
    if k == 'f15':
        for i, f in F15.items(): n += save(f'_dbg/fgga/F-15/Models/Liveries/{f}.jpg', f'assets/skins/f15/{i}.webp')
        print('f15', len(F15), 'paint schemes', round(n / 1e6, 1), 'MB')
