# Country-wide far-terrain colour map for the jets page (sim/f22/earth.js backdrop): the per-tile photo overviews
# (scenery/earth/<tile>/photo) shrunk to 128 px per degree. Output scenery/earth/far.jpg (same frame as overview.json).
import json, os
from PIL import Image
R = os.path.join(os.path.dirname(__file__), '..', '..', 'scenery', 'earth')
m = json.load(open(os.path.join(R, 'overview.json'), encoding='utf-8'))
PX = 128
out = Image.new('RGB', (m['w'], m['h']), (30, 52, 66))
n = 0
for t in sorted(os.listdir(R)):
    p = os.path.join(R, t, 'tile.json')
    if len(t) != 7 or not os.path.exists(p): continue
    j = json.load(open(p, encoding='utf-8'))
    ph = j.get('photo')
    if not ph: continue
    im = Image.open(os.path.join(R, t, ph['dir'], ph['ov']))
    im.draft('RGB', (256, 256))
    im = im.convert('RGB').resize((PX, PX), Image.LANCZOS)
    out.paste(im, ((j['lon'] - m['lo0']) * PX, (m['la1'] - 1 - j['lat']) * PX))
    n += 1
out.save(os.path.join(R, 'far.jpg'), quality=88)
print(n, 'tiles', os.path.getsize(os.path.join(R, 'far.jpg')))
