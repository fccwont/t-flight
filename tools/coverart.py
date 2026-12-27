# Title pictures for Discord from assets/ui/cover.jpg -> _release/discord/{cover_16x9,cover}.png
from PIL import Image, ImageDraw, ImageFont, ImageFilter
B = 'C:/Windows/Fonts/bahnschrift.ttf'
def font(size, w):
    f = ImageFont.truetype(B, size); f.set_variation_by_axes([w, 100]); return f
def title(im, x, y, size, center=False):
    parts = [(c, font(size, 700 if i == 0 else 300)) for i, c in enumerate('T-FLIGHT')]
    tr = size * 0.17
    width = sum(f.getlength(c) + tr for c, f in parts) - tr
    if center: x -= width / 2
    layer = Image.new('L', im.size, 0); d = ImageDraw.Draw(layer)
    for c, f in parts: d.text((x, y), c, font=f, fill=255, anchor='ls'); x += f.getlength(c) + tr
    shade = layer.filter(ImageFilter.GaussianBlur(size * 0.12)).point(lambda v: int(v * 0.35))
    im.paste((10, 25, 40), mask=shade); im.paste((255, 255, 255), mask=layer)
src = Image.open('assets/ui/cover.jpg').convert('RGB')
w = src.copy(); title(w, 960, 892, 104, True); w.save('_release/discord/cover_16x9.png') # title over the dark water, the sky has clouds
q = src.crop((470, 0, 1550, 1080)).resize((1024, 1024), Image.LANCZOS); title(q, 512, 872, 92, True); q.save('_release/discord/cover.png')
s = Image.new('RGB', (1800, 700)); s.paste(w.resize((1067, 600)), (10, 50)); s.paste(q.resize((600, 600)), (1090, 50)); s.save('_shots/cv_t.jpg', quality=90)
