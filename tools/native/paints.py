# second half of paints.mjs: finds which paint each recording wears, writes the pictures that are not jpg files yet and the list
import io, json, os, struct, sys
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
OUT = 'native/data/paints'
def small(im): return np.asarray(im.convert('RGB').resize((48, 48), Image.BOX), dtype=np.float32)
def recorded(ac):                                                    # all colour pictures of the raw recording: (number, w, h, 48 x 48)
    f = open(f'native/data/frames/ac_{ac}.tfc', 'rb'); f.seek(0, 2); size = f.tell(); at = 0; heads = {}; l = []
    while at < size:
        f.seek(at); h = f.read(8); t = h[:4].decode('latin1'); k = struct.unpack('<I', h[4:])[0]
        if t == 'TEX ': w = struct.unpack('<20I', f.read(80)); heads[w[0]] = w
        if t == 'TEXD':
            n, level = struct.unpack('<2I', f.read(8)); w = heads.get(n)
            if w and level == 0 and w[2] in (0x8C43, 0x8C41) and w[3] >= 256:
                b = np.frombuffer(f.read(w[3] * w[4] * 4), dtype=np.uint8)
                if len(b) == w[3] * w[4] * 4: l.append((n, w[3], w[4], small(Image.fromarray(b.reshape(w[4], w[3], 4)[:, :, :3]))))
        at += 8 + k * 4
    return l
def inside(path, names):                                             # the colour pictures of these materials in a glb
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); base = 20 + n + 8; r = {}
    for m in j['materials']:
        c = m.get('pbrMetallicRoughness', {}).get('baseColorTexture'); name = m.get('name', '')
        if not c or name not in names or name in r: continue
        t = j['textures'][c['index']]; s = t['source'] if 'source' in t else list(t['extensions'].values())[0]['source']; v = j['bufferViews'][j['images'][s]['bufferView']]
        o = base + v.get('byteOffset', 0); r[name] = Image.open(io.BytesIO(b[o:o + v['byteLength']]))
    return r
def keep(im, path):
    if not os.path.exists(path): os.makedirs(os.path.dirname(path), exist_ok=True); im.convert('RGB').save(path, quality=91, subsampling=0)
    return path
def shown(ac, names, pics, files):                                   # which pictures of the model on the aircraft page belong to which material
    b = inside(f'assets/ui/show/{ac}.glb', names); r = {}            # (one that is used with and without transparency is there twice: .jpg and .png)
    for m, im in b.items():
        s = small(im); d = min((float(np.abs(s - q).mean()), i) for i, q in enumerate(pics)); r[m] = [i for i, x in enumerate(files) if x.split('.')[0] == files[d[1]].split('.')[0]]
        if d[0] > 4: print('  not sure', ac, m, d)
    return r
models = {l.split(' ')[1]: [w.split(':')[0] for w in l.split(' ')[2:]] for l in open('native/data/show/list.txt').read().split('\n') if l.startswith('model ')}
def flown(ac, names):                                                # the same for the models flown by others, where the picture is one of its own
    b = inside(f'assets/ui/show/{ac}.glb', names); r = []
    for l in open('native/data/fly/list.txt').read().split('\n'):
        w = l.split(' ')
        if w[0] != 'model' or w[1] not in ('up_' + ac, 'dn_' + ac): continue
        pics = [small(Image.open('native/data/fly/' + x.split(':')[0])) for x in w[2:]]; k = {}
        for m, im in b.items():
            d = min((float(np.abs(small(im) - q).mean()), i) for i, q in enumerate(pics))
            if d[0] < 4: k[m] = d[1]
        r.append('mate;' + w[1] + ';' + ','.join(f'{m}={i}' for m, i in k.items()))
    return r
lines = []; data = json.load(open(sys.argv[1], encoding='utf-8'))
for ac, a in data.items():
    names = {m for p in a['paints'] for m in p['files']}; own = inside(a['glb'], names); rec = recorded(ac); best = {}
    for p in a['paints']:
        total = 0; n = 0
        for m in names:
            im = own.get(m) if p['id'] == 'default' and m not in p['files'] else Image.open(p['files'][m]) if m in p['files'] else None
            if im is None: continue
            s = small(im); d = [(float(np.abs(s - q[3]).mean()), q[0], q[1], q[2]) for q in rec]; k = min(d) if d else (99, 0, 0, 0); total += k[0]; n += 1
        best[p['id']] = total / max(1, n)
    worn = min(best, key=best.get); order = sorted(best.values())
    print(ac, len(a['paints']), 'paints, recorded:', worn, round(best[worn], 2), 'next', round(order[1], 2) if len(order) > 1 else '', 'missing in the glb:', sorted(names - set(own)))
    on = shown(ac, names, [small(Image.open('native/data/show/' + x)) for x in models[ac]], models[ac]); print('   ', on); lines.append('show;' + ac + ';' + ','.join(f'{m}={i}' for m, l in on.items() for i in l))
    more = flown(ac, names); print('   ', *more); lines += more
    for p in a['paints']:
        files = {}
        for m in sorted(names):
            if m in p['files']:
                q = p['files'][m]; files[m] = q if q.endswith('.jpg') else keep(Image.open(q), f"{OUT}/{ac}/{os.path.basename(q)[:-5]}.jpg")
            elif m in own: files[m] = keep(own[m], f"{OUT}/{ac}/default_{m}.jpg")
        lines.append(';'.join([ac, p['id'], p['name'], '1' if p['id'] == worn else '0', ','.join(f'{m}={q}' for m, q in files.items())]))
open(f'{OUT}/list.txt', 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
print(len(lines), 'paints,', round(sum(os.path.getsize(os.path.join(d, x)) for d, _, f in os.walk(OUT) for x in f) / 1e6, 1), 'MB')
