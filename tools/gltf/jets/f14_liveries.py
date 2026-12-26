# Real paint schemes of the F-14 from the liveries of the FlightGear F-14B (GPL-2.0-or-later) -> assets/skins/f14/<id>_<part>.webp
#   python -I tools/gltf/jets/f14_liveries.py
# Left out: 'topgun' (film), 'VF-1_wolfpack' (files cannot be read), 'VF-24Rage212' (no source for this camouflage)
import os
from PIL import Image
D = '_dbg/fgga/f-14b/Models/Liveries/'; OUT = 'assets/skins/f14/'
L = {'santa': 'VF-103_santa', 'vf102': 'VF-102', 'vf101': '.VF-101_Grim Reapers', 'vf2': '.VF-2_Bounty Hunters', 'vf11': '.redrippers2', 'vf32': '.swordmen', 'vf211': '.checkmates', 'nsawc': '.NSAWC Aggressor', 'nasa': '.nasa'}
PART = {'side1': 'side1', 'side2': 'side2', 'topbottom1': 'tb1', 'topbottom2': 'tb2'}
os.makedirs(OUT, exist_ok=True); n = 0
for i, f in L.items():
    for p, q in PART.items():
        im = Image.open(D + (p + f if f[0] == '.' else f + p) + '.png'); im = im.convert('RGBA') if im.mode in ('RGBA', 'P') else im.convert('RGB')
        if im.mode == 'RGBA' and im.getchannel('A').getextrema()[0] >= 250: im = im.convert('RGB')
        if im.size != (1024, 1024): im = im.resize((1024, 1024), Image.LANCZOS)
        d = f'{OUT}{i}_{q}.webp'; im.save(d, 'WEBP', quality=90, method=5); n += os.path.getsize(d); print(d, im.mode, os.path.getsize(d) // 1024, 'KB', '' if im.mode == 'RGB' else im.getchannel('A').getextrema())
print(len(L), 'paint schemes', round(n / 1e6, 1), 'MB')
