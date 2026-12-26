# Print model-space bounding boxes of named glTF nodes (accumulating node transforms).
# Usage: python tools/gltf_bounds.py scene.gltf [depthFilter]
import json, sys, math

g = json.load(open(sys.argv[1], encoding='utf-8'))
N = g['nodes']

def mat_mul(a, b):  # column-major 4x4
    return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4)]

def local(n):
    if 'matrix' in n:
        return n['matrix']
    t = n.get('translation', [0, 0, 0]); r = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    R = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
         2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
         0, 0, 0, 1]
    for c in range(3):
        for r_ in range(3):
            R[r_ + 4 * c] *= s[c]
    R[12], R[13], R[14] = t
    return R

def apply(m, p):
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]

boxes = {}
def walk(i, parent, path):
    n = N[i]
    m = mat_mul(parent, local(n))
    name = n.get('name', f'#{i}')
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    if 'mesh' in n:
        for p in g['meshes'][n['mesh']]['primitives']:
            a = g['accessors'][p['attributes']['POSITION']]
            mn, mx = a['min'], a['max']
            for cx in (mn[0], mx[0]):
                for cy in (mn[1], mx[1]):
                    for cz in (mn[2], mx[2]):
                        q = apply(m, [cx, cy, cz])
                        for k in range(3):
                            lo[k] = min(lo[k], q[k]); hi[k] = max(hi[k], q[k])
    for c in n.get('children', []):
        clo, chi = walk(c, m, path + [name])
        for k in range(3):
            lo[k] = min(lo[k], clo[k]); hi[k] = max(hi[k], chi[k])
    boxes[(len(path), name)] = (lo, hi)
    return lo, hi

I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
for r in g['scenes'][g.get('scene', 0)]['nodes']:
    walk(r, I, [])
want = int(sys.argv[2]) if len(sys.argv) > 2 else 6
for (d, name), (lo, hi) in boxes.items():
    if d in (want, want + 1) and lo[0] != math.inf:
        f = lambda v: ' '.join(f'{x:8.2f}' for x in v)
        print(f'{"  " * (d - want)}{name[:42]:42s} min {f(lo)}  max {f(hi)}')
