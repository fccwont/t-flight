# Base colours of the C-17 deck at 128 px for the light calculation: python -I pack_c17x_small.py <dir with *.PNG.DDS> <out dir> <name> ...
import sys, os, io, struct
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
T, O = sys.argv[1], sys.argv[2]; os.makedirs(O, exist_ok=True)
for n in sys.argv[3:]:
    f = os.path.join(T, n + '.PNG.DDS')
    if not os.path.exists(f): print('missing', n); continue
    b = open(f, 'rb').read(); h, w = struct.unpack('<II', b[12:20]); cc = b[84:88]; hd = 148 if cc == b'DX10' else 128; bb = 8 if cc == b'DXT1' else 16; o = hd; W, H = w, h
    while max(W, H) // 2 >= 128: o += max(1, (W + 3) // 4) * max(1, (H + 3) // 4) * bb; W //= 2; H //= 2
    k = ((W + 3) // 4) * ((H + 3) // 4) * bb; q = bytearray(b[:hd]); q[12:20] = struct.pack('<II', H, W); q[28:32] = struct.pack('<I', 1)
    Image.open(io.BytesIO(bytes(q) + b[o:o + k])).convert('RGBA').resize((128, 128), Image.BOX).save(os.path.join(O, n + '.png'))
