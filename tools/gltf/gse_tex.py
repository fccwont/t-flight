# Cleans the FlightGear ground vehicle textures (operator / oil company marks out, plain "TGS" lettering in) for pack_gse.mjs.
#   python -I tools/gltf/gse_tex.py <download dir> <out dir>
import sys, os
from PIL import Image, ImageDraw, ImageFont, ImageChops
D, O = sys.argv[1], sys.argv[2]
os.makedirs(O, exist_ok=True)
S7, S8 = '777/Models/Ground/Services/', '737-800YV/Models/Services/'
rd = lambda f: Image.open(os.path.join(D, f)).convert('RGBA')
NAVY, RED = (24, 38, 84, 255), (200, 16, 46, 255)
def font(s): return ImageFont.truetype('C:/Windows/Fonts/arialbi.ttf', s)
def text(im, xy, s, size, col=NAVY, rot=0, flip=False):  # centred at xy
    f = font(size); b = f.getbbox(s); t = Image.new('RGBA', (b[2] - b[0] + 8, b[3] - b[1] + 8), (0, 0, 0, 0))
    ImageDraw.Draw(t).text((4 - b[0], 4 - b[1]), s, font=f, fill=col)
    if flip: t = t.transpose(Image.FLIP_LEFT_RIGHT)
    if rot: t = t.rotate(rot, expand=True, resample=Image.BICUBIC)
    im.alpha_composite(t, (int(xy[0] - t.width / 2), int(xy[1] - t.height / 2)))
def cover(im, src, box):  # paste src (a clean patch) stretched over box
    im.paste(src.resize((box[2] - box[0], box[3] - box[1]), Image.BICUBIC), box[:2])
out = {}
out['volvo'] = rd(S7 + 'Stairs/truck.png')
c = rd(S7 + 'Catering/Catering_Loader_Truck_VolvoFM_cargo.png'); clean = c.crop((4, 268, 364, 384))
cover(c, c.crop((130, 268, 360, 384)), (130, 8, 360, 122)); cover(c, c.crop((10, 268, 360, 384)), (10, 140, 360, 252)); out['cbox'] = c
f = rd(S7 + 'Fuel-Truck/Fuel_Truck_Short_VolvoFM_cargo.png')
cover(f, clean, (0, 0, 376, 188)); cover(f, clean, (0, 188, 376, 376)); cover(f, clean.crop((0, 0, 60, 116)), (396, 8, 506, 172))
for y, r in ((60, 180), (300, 0)): text(f, (270, y), 'JET A-1', 30, (30, 30, 30, 255), r)
out['fbox'] = f
out['dbox'] = rd(S8 + 'De-Icing/volvo_deicing_truck_cargo.png')
out['dcab'] = rd(S8 + 'De-Icing/volvo_deicing_truck.png')
b = rd(S8 + 'Bus/bus.png'); g = (101, 101, 116, 255)
d = ImageDraw.Draw(b)
for q in ((165, 78, 258, 106), (275, 222, 380, 248), (212, 232, 262, 256)): d.rectangle(q, fill=g)
for q in ((38, 316, 160, 338), (38, 402, 88, 420), (238, 320, 360, 362), (365, 20, 432, 38), (208, 22, 255, 32)): d.rectangle(q, fill=(24, 25, 30, 255))
text(b, (212, 92), 'TGS', 24, (255, 255, 255, 255)); text(b, (318, 236), 'TGS', 24, (255, 255, 255, 255)); text(b, (99, 327), 'APRON', 16, (255, 190, 40, 255)); text(b, (298, 340), 'TGS', 26, (255, 255, 255, 255))
out['bus'] = b
s = rd(S7 + 'Stairs/green-orange.png'); base = rd(S7 + 'Stairs/blank.png')
px, bp = s.load(), base.load()  # the green / orange side band in TGS navy / red
for y in range(s.height):
    for x in range(s.width):
        r, gg, bb, a = px[x, y]
        if gg > r + 40 and gg > bb + 20: px[x, y] = NAVY
        elif r > bb + 80 and r > 150: px[x, y] = RED
text(s, (700, 285), 'TGS', 74, NAVY, -36, True); text(s, (650, 590), 'TGS', 74, NAVY, -36)
out['stairs'] = s
out['metal'] = rd(S7 + 'Stairs/stairs-metal.png')
k = rd('737-800YV/Models/Autopush/Kalmar_FB250.png'); text(k, (118, 200), 'TGS', 60, NAVY, 90); out['kalmar'] = k
G = 'fgdata/Airport/Pushback/'
for n in ('Goldhofert', 'Forklift'):
    im = rd(G + n + '.png'); print(n, im.size, im.getchannel('A').getextrema()); im = im.crop((0, 0, 512, 512)); q = im.load()
    for y in range(512):
        for x in range(512):
            r, gg, bb, a = q[x, y]
            if r > gg + 60 and bb > gg + 60: q[x, y] = (40, 44, 50, 255)  # (magenta placard on the windscreen)
    out[n.lower()] = im
out['loader'] = rd('707/loader.png').crop((0, 0, 256, 512))
out['trailer'] = rd(S7 + 'Baggage/container_trailer.png')
a = rd(S7 + 'Baggage/container_AKH.png'); pl = a.crop((130, 230, 390, 290))
for q in ((108, 536, 396, 640), (112, 776, 388, 870), (425, 165, 500, 192)): cover(a, pl, q)
d = ImageDraw.Draw(a)
for y in (585, 822): d.rectangle((150, y - 36, 350, y + 36), fill=(226, 230, 230, 255)); text(a, (250, y), 'TGS', 56)
out['akh'] = a.resize((512, 512), Image.LANCZOS)
u = rd(S7 + 'External-Power/texture.png'); text(u, (90, 320), 'TGS', 44); text(u, (250, 60), 'TGS', 40); out['gpu'] = u
out['cart'] = rd('737-300/gputex.png').resize((256, 256), Image.LANCZOS)
out['fire'] = rd('fgdata/Airport/Vehicle/hoskosh-ti-1500.png')
F = '767-300/Models/Operations/Followme/'
for n in ('follow_me', 'followme_wheel', 'followmeoutside_sider', 'followmeoutside_sidel', 'followmeoutside_top', 'Material1'): out[n] = rd(F + n + '.rgb').resize((256, 256), Image.LANCZOS)
print('deice cab same as volvo:', ImageChops.difference(out['volvo'].convert('RGB'), out['dcab'].convert('RGB')).getbbox())
for n, im in out.items(): im.save(os.path.join(O, n + '.png'))
S = Image.new('RGB', (1500, 1250), (200, 0, 200))
for i, (n, im) in enumerate(list(out.items())): t = im.resize((246, 246)); S.paste(t, ((i % 6) * 250, (i // 6) * 250), t)
S.save(os.path.join(O, '_sheet.jpg'))
