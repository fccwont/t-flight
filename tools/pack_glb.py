# Pack a .gltf (+ .bin + image files) into a single .glb, optionally keeping only some top-level parts.
# Usage: python tools/pack_glb.py <scene.gltf> <out.glb> [keepParent=keepChild1,keepChild2] [options]
# Example (Sketchfab Cessna172, exterior only):
#   python tools/pack_glb.py scene.gltf assets/models/c172.glb "Cessna-172=Cessna_Exterior"
#
# Options (all optional; without them the output is the same as before, only smaller because unused
# accessors / buffer views are no longer copied):
#   --max-tex N            downscale every texture whose larger side exceeds N px (Pillow, keeps aspect)
#   --tex NAME=N           per-image limit (NAME = substring of the image file name), e.g. --tex Carpet=1024
#   --jpeg-quality Q       JPEG quality for re-encoded opaque images (default 90)
#   --drop REGEX           remove nodes whose name matches REGEX (whole subtree); repeatable
#   --drop-file FILE       one REGEX per line (# comments allowed); exact names: ^name$
#   --alpha-mask MATNAME   switch a BLEND material to MASK (alphaCutoff 0.5); repeatable
# Animation channels that target removed nodes are dropped (and empty animations with them).
# Example (Learjet 35A, see sim/aircraft/jet/build/build_lj35.mjs):
#   python tools/pack_glb.py _shots/lj35src/scene.gltf out.glb --max-tex 2048 --drop-file sim/aircraft/jet/build/lj35_drop.txt
import json, os, struct, sys, re, io

args = sys.argv[1:]
src, out = args[0], args[1]
keep = None
max_tex = None
tex_limits = []
jpeg_q = 90
drops = []
alpha_mask = set()
i = 2
while i < len(args):
    a = args[i]
    if a == '--max-tex': max_tex = int(args[i + 1]); i += 2
    elif a == '--tex':
        k, v = args[i + 1].rsplit('=', 1); tex_limits.append((k, int(v))); i += 2
    elif a == '--jpeg-quality': jpeg_q = int(args[i + 1]); i += 2
    elif a == '--drop': drops.append(re.compile(args[i + 1])); i += 2
    elif a == '--drop-file':
        for line in open(args[i + 1], encoding='utf-8'):
            line = line.strip()
            if line and not line.startswith('#'): drops.append(re.compile(line))
        i += 2
    elif a == '--alpha-mask': alpha_mask.add(args[i + 1]); i += 2
    elif '=' in a and not a.startswith('--') and keep is None: keep = a; i += 1
    else: sys.exit(f'pack_glb: unknown argument {a}')

base = os.path.dirname(os.path.abspath(src))
g = json.load(open(src, encoding='utf-8'))
nodes = g['nodes']

if keep:
    parent, children = keep.split('=')
    children = set(children.split(','))
    for n in nodes:
        if n.get('name') == parent:
            n['children'] = [c for c in n.get('children', []) if nodes[c].get('name') in children]

dropped = 0
if drops:
    for n in nodes:
        if 'children' in n:
            before = len(n['children'])
            n['children'] = [c for c in n['children'] if not any(r.search(nodes[c].get('name', '')) for r in drops)]
            dropped += before - len(n['children'])
    for s in g['scenes']:
        s['nodes'] = [c for c in s['nodes'] if not any(r.search(nodes[c].get('name', '')) for r in drops)]

for m in g.get('materials', []):
    if m.get('name') in alpha_mask:
        m['alphaMode'] = 'MASK'
        m['alphaCutoff'] = 0.5

# ---------- what the scene still uses: nodes -> meshes -> accessors / materials -> textures -> images ----------
used_nodes = []
def walk(i):
    used_nodes.append(i)
    for c in nodes[i].get('children', []):
        walk(c)
scene_idx = g.get('scene', 0)
for r in g['scenes'][scene_idx]['nodes']:
    walk(r)
node_map = {old: new for new, old in enumerate(used_nodes)}

used_meshes = sorted({nodes[i]['mesh'] for i in used_nodes if 'mesh' in nodes[i]})
mesh_map = {old: new for new, old in enumerate(used_meshes)}
used_mats = set()
used_acc = set()
for mi in used_meshes:
    for p in g['meshes'][mi]['primitives']:
        if 'material' in p: used_mats.add(p['material'])
        used_acc.update(p['attributes'].values())
        if 'indices' in p: used_acc.add(p['indices'])
        for t in p.get('targets', []): used_acc.update(t.values())

# animations: keep channels whose target survived
anims = []
for an in g.get('animations', []):
    chans = [c for c in an['channels'] if c['target'].get('node') in node_map]
    if not chans: continue
    smap = {}
    samplers = []
    for c in chans:
        s = c['sampler']
        if s not in smap:
            smap[s] = len(samplers)
            samplers.append(dict(an['samplers'][s]))
    for s in samplers:
        used_acc.add(s['input']); used_acc.add(s['output'])
    anims.append({**{k: v for k, v in an.items() if k not in ('channels', 'samplers')},
                  'channels': [{**c, 'sampler': smap[c['sampler']], 'target': {**c['target'], 'node': node_map[c['target']['node']]}} for c in chans],
                  'samplers': samplers})

used_mats = sorted(used_mats)
mat_map = {old: new for new, old in enumerate(used_mats)}
def tex_refs(o, out):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == 'index' and isinstance(v, int):
                out.append(o)
            else:
                tex_refs(v, out)
    elif isinstance(o, list):
        for v in o:
            tex_refs(v, out)
    return out
tex_slots = []
for mi in used_mats:
    tex_refs(g['materials'][mi], tex_slots)
used_tex = sorted({t['index'] for t in tex_slots})
tex_map = {old: new for new, old in enumerate(used_tex)}
used_imgs = sorted({g['textures'][t]['source'] for t in used_tex if 'source' in g['textures'][t]})
img_map = {old: new for new, old in enumerate(used_imgs)}
used_samp = sorted({g['textures'][t]['sampler'] for t in used_tex if 'sampler' in g['textures'][t]})
samp_map = {old: new for new, old in enumerate(used_samp)}
used_acc = sorted(used_acc)
acc_map = {old: new for new, old in enumerate(used_acc)}

# ---------- binary: copy only the buffer views still referenced, then the (re-encoded) images ----------
bins = [open(os.path.join(base, b['uri'].replace('%20', ' ')), 'rb').read() for b in g['buffers']]
blob = bytearray()
def put(data):
    while len(blob) % 4:
        blob.append(0)
    off = len(blob)
    blob.extend(data)
    return off
new_views = []
view_map = {}  # whole views (sparse accessors only)
COMP_N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
COMP_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
def whole_view(bvi):
    if bvi not in view_map:
        bv = g['bufferViews'][bvi]
        data = bins[bv.get('buffer', 0)][bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        nv = {k: v for k, v in bv.items() if k not in ('buffer', 'byteOffset')}
        nv['buffer'] = 0
        nv['byteOffset'] = put(data)
        view_map[bvi] = len(new_views)
        new_views.append(nv)
    return view_map[bvi]
new_acc = []
for ai in used_acc:
    a = dict(g['accessors'][ai])
    if 'bufferView' in a:
        # copy just this accessor's bytes (Sketchfab packs many accessors into one big view)
        bv = g['bufferViews'][a['bufferView']]
        es = COMP_SIZE[a['componentType']] * COMP_N[a['type']]
        stride = bv.get('byteStride') or es
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        length = (a['count'] - 1) * stride + es if a['count'] else 0
        data = bins[bv.get('buffer', 0)][start: start + length]
        nv = {'buffer': 0, 'byteOffset': put(data), 'byteLength': len(data)}
        if bv.get('byteStride'): nv['byteStride'] = bv['byteStride']
        if 'target' in bv: nv['target'] = bv['target']
        a['bufferView'] = len(new_views)
        a.pop('byteOffset', None)
        new_views.append(nv)
    if 'sparse' in a:
        sp = json.loads(json.dumps(a['sparse']))
        sp['indices']['bufferView'] = whole_view(sp['indices']['bufferView'])
        sp['values']['bufferView'] = whole_view(sp['values']['bufferView'])
        a['sparse'] = sp
    new_acc.append(a)

def image_bytes(img):
    if 'uri' in img:
        uri = img['uri']
        if uri.startswith('data:'):
            import base64
            return base64.b64decode(uri.split(',', 1)[1]), uri.split(';')[0][5:], uri
        path = os.path.join(base, uri.replace('%20', ' '))
        return open(path, 'rb').read(), 'image/png' if path.lower().endswith('.png') else 'image/jpeg', uri
    bv = g['bufferViews'][img['bufferView']]
    data = bins[bv.get('buffer', 0)][bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
    return data, img.get('mimeType', 'image/png'), img.get('name', '')

def limit_for(name):
    lim = max_tex
    for k, v in tex_limits:
        if k in name: lim = v if lim is None else min(lim, v)
    return lim

resized = 0
new_imgs = []
for ii in used_imgs:
    img = g['images'][ii]
    data, mime, name = image_bytes(img)
    lim = limit_for(name)
    if lim:
        from PIL import Image
        im = Image.open(io.BytesIO(data))
        if max(im.size) > lim:
            k = lim / max(im.size)
            size = (max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k)))
            alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
            if alpha:
                im = im.convert('RGBA')
                alpha = im.getchannel('A').getextrema()[0] < 255
            im = im.convert('RGBA' if alpha else 'RGB').resize(size, Image.LANCZOS)
            buf = io.BytesIO()
            if alpha:
                im.save(buf, 'PNG', optimize=True); mime = 'image/png'
            else:
                im.save(buf, 'JPEG', quality=jpeg_q, optimize=True); mime = 'image/jpeg'
            data = buf.getvalue()
            resized += 1
    new_views.append({'buffer': 0, 'byteOffset': put(data), 'byteLength': len(data)})
    ni = {'bufferView': len(new_views) - 1, 'mimeType': mime}
    if name and not name.startswith('data:'): ni['name'] = os.path.splitext(os.path.basename(name))[0]
    new_imgs.append(ni)
while len(blob) % 4:
    blob.append(0)

# ---------- remap the JSON ----------
new_nodes = []
for oi in used_nodes:
    n = dict(nodes[oi])
    if 'children' in n:
        n['children'] = [node_map[c] for c in n['children']]
        if not n['children']: del n['children']
    if 'mesh' in n: n['mesh'] = mesh_map[n['mesh']]
    for k in ('skin', 'camera'):
        n.pop(k, None)
    new_nodes.append(n)
new_meshes = []
for mi in used_meshes:
    m = json.loads(json.dumps(g['meshes'][mi]))
    for p in m['primitives']:
        p['attributes'] = {k: acc_map[v] for k, v in p['attributes'].items()}
        if 'indices' in p: p['indices'] = acc_map[p['indices']]
        if 'material' in p: p['material'] = mat_map[p['material']]
        if 'targets' in p: p['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in p['targets']]
    new_meshes.append(m)
new_mats = [json.loads(json.dumps(g['materials'][mi])) for mi in used_mats]
slots = tex_refs(new_mats, [])
for t in slots:
    t['index'] = tex_map[t['index']]
new_tex = []
for ti in used_tex:
    t = dict(g['textures'][ti])
    if 'source' in t: t['source'] = img_map[t['source']]
    if 'sampler' in t: t['sampler'] = samp_map[t['sampler']]
    new_tex.append(t)
for an in anims:
    for s in an['samplers']:
        s['input'] = acc_map[s['input']]; s['output'] = acc_map[s['output']]

g['nodes'] = new_nodes
g['scenes'] = [{**g['scenes'][scene_idx], 'nodes': [node_map[r] for r in g['scenes'][scene_idx]['nodes']]}]
g['scene'] = 0
g['meshes'] = new_meshes
g['materials'] = new_mats
g['textures'] = new_tex
g['images'] = new_imgs
g['samplers'] = [g['samplers'][si] for si in used_samp] if used_samp else []
g['accessors'] = new_acc
g['bufferViews'] = new_views
g['buffers'] = [{'byteLength': len(blob)}]
if anims: g['animations'] = anims
else: g.pop('animations', None)
for k in ('skins', 'cameras'):
    g.pop(k, None)
for k in ('samplers', 'textures', 'images', 'materials'):
    if not g[k]: del g[k]
used_ext = set()
def find_ext(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == 'extensions' and isinstance(v, dict): used_ext.update(v.keys())
            find_ext(v)
    elif isinstance(o, list):
        for v in o: find_ext(v)
find_ext({k: g[k] for k in ('materials', 'textures', 'nodes', 'meshes') if k in g})
if 'extensionsUsed' in g:
    g['extensionsUsed'] = [e for e in g['extensionsUsed'] if e in used_ext]
    if not g['extensionsUsed']: del g['extensionsUsed']
if 'extensionsRequired' in g:
    g['extensionsRequired'] = [e for e in g['extensionsRequired'] if e in used_ext]
    if not g['extensionsRequired']: del g['extensionsRequired']

js = json.dumps(g, separators=(',', ':')).encode('utf-8')
while len(js) % 4:
    js += b' '
total = 12 + 8 + len(js) + 8 + len(blob)
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
with open(out, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, total))
    f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
    f.write(struct.pack('<I4s', len(blob), b'BIN\x00')); f.write(blob)
tris = 0
for m in new_meshes:
    for p in m['primitives']:
        a = new_acc[p['indices']] if 'indices' in p else new_acc[p['attributes']['POSITION']]
        tris += a['count'] // 3 if 'indices' in p else a['count'] // 3
print(f'{out}: {total / 1e6:.1f} MB, nodes kept {len(used_nodes)} (dropped subtrees {dropped}), meshes {len(new_meshes)}, '
      f'materials {len(new_mats)}, images {len(new_imgs)} (resized {resized}), triangles {tris}, '
      f'animation channels {sum(len(a["channels"]) for a in anims)}')
