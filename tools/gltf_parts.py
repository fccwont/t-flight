# List connected components (islands) of the meshes under a glTF node, in model space, with bbox center/size.
# Usage: python tools/gltf_parts.py scene.gltf <nodeNameSubstring> [minSize]
import json, sys, struct, os, math
from collections import defaultdict

path, want = sys.argv[1], sys.argv[2]
minsize = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
g = json.load(open(path, encoding='utf-8'))
base = os.path.dirname(os.path.abspath(path))
bins = [open(os.path.join(base, b['uri']), 'rb').read() for b in g['buffers']]
N = g['nodes']

def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    buf = bins[bv.get('buffer', 0)]; off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    comps = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    fmt = {5126: 'f', 5125: 'I', 5123: 'H', 5121: 'B'}[a['componentType']]
    size = struct.calcsize(fmt); stride = bv.get('byteStride', size * comps)
    out = []
    for k in range(a['count']):
        o = off + k * stride
        out.append(struct.unpack_from('<' + fmt * comps, buf, o))
    return out

def mat_mul(a, b):
    return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4)]
def local(n):
    if 'matrix' in n: return n['matrix']
    t = n.get('translation', [0, 0, 0]); x, y, z, w = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    R = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]
    for c in range(3):
        for r in range(3): R[r + 4 * c] *= s[c]
    R[12], R[13], R[14] = t
    return R
def apply(m, p):
    return (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14])

found = []
def walk(i, parent, inside):
    n = N[i]; m = mat_mul(parent, local(n))
    inside = inside or want in n.get('name', '')
    if inside and 'mesh' in n:
        for p in g['meshes'][n['mesh']]['primitives']:
            pos = [apply(m, v) for v in acc(p['attributes']['POSITION'])]
            idx = [t[0] for t in acc(p['indices'])] if 'indices' in p else list(range(len(pos)))
            found.append((n.get('name'), g['materials'][p['material']]['name'] if 'material' in p else '-', pos, idx))
    for c in n.get('children', []): walk(c, m, inside)
I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
for r in g['scenes'][0]['nodes']: walk(r, I, False)

for name, mat, pos, idx in found:
    # union-find on vertices sharing a triangle, plus vertices at identical positions
    par = list(range(len(pos)))
    def f(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    def u(a, b):
        a, b = f(a), f(b)
        if a != b: par[a] = b
    for t in range(0, len(idx) - 2, 3):
        u(idx[t], idx[t + 1]); u(idx[t], idx[t + 2])
    seen = {}
    for k, p in enumerate(pos):
        key = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
        if key in seen: u(k, seen[key])
        else: seen[key] = k
    comps = defaultdict(list)
    for k in range(len(pos)): comps[f(k)].append(pos[k])
    rows = []
    for vs in comps.values():
        lo = [min(v[a] for v in vs) for a in range(3)]; hi = [max(v[a] for v in vs) for a in range(3)]
        size = [hi[a] - lo[a] for a in range(3)]
        if max(size) < minsize: continue
        rows.append(([(lo[a] + hi[a]) / 2 for a in range(3)], size, len(vs)))
    rows.sort(key=lambda r: (-round(r[0][1], 1), -r[0][0]))
    print(f'== {name} [{mat}] {len(pos)} verts, {len(rows)} islands >= {minsize}')
    for c, s, n in rows[:80]:
        print(f'  c ({c[0]:6.3f},{c[1]:6.3f},{c[2]:6.3f})  size ({s[0]:.3f},{s[1]:.3f},{s[2]:.3f})  v{n}')
