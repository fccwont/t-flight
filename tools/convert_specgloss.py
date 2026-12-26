# Converts a Sketchfab-style glTF that uses KHR_materials_pbrSpecularGlossiness (dropped by three.js r147+) into a
# standard metal/roughness glTF: base colour (PNG when it has alpha, else JPG) + ARM (R=AO, G=roughness, B=metalness)
# via the Khronos spec/gloss -> metal/rough conversion; normal / emissive / occlusion maps are kept. Missing textures
# fall back to the material factors. Writes <name>_mr.gltf next to the input.
# Usage: python tools/convert_specgloss.py assets/mmo/models/<model>/scene.gltf [maxSize=2048]
import json, os, sys
import numpy as np
from PIL import Image

src = sys.argv[1]; MAX = int(sys.argv[2]) if len(sys.argv) > 2 else 2048
root = os.path.dirname(src); g = json.load(open(src))
DIEL = 0.04
old_images, old_textures = g.get('images', []), g.get('textures', [])

def load(i, mode, size=None):
    im = Image.open(os.path.join(root, old_images[old_textures[i]['source']]['uri']))
    s = size or min(max(im.size), MAX)
    if im.size != (s, s): im = im.resize((s, s), Image.LANCZOS)
    return np.asarray(im.convert(mode), dtype=np.float32) / 255.0

def lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, 1), 1 / 2.4) - 0.055)
def bright(c): return np.sqrt(0.299 * c[..., 0] ** 2 + 0.587 * c[..., 1] ** 2 + 0.114 * c[..., 2] ** 2)
def solve_metallic(diffuse, specular, oms):
    a = DIEL; b = diffuse * oms / (1 - DIEL) + specular - 2 * DIEL; c = DIEL - specular
    m = np.clip((-b + np.sqrt(np.maximum(b * b - 4 * a * c, 0))) / (2 * a), 0, 1)
    return np.where(specular < DIEL, 0.0, m)
def convert(dif, spec, gloss):
    oms = 1 - spec.max(-1); metal = solve_metallic(bright(dif), bright(spec), oms)
    base_d = dif * (oms / (1 - DIEL) / np.maximum(1 - metal, 1e-4))[..., None]
    base_s = (spec - DIEL * (1 - metal)[..., None]) / np.maximum(metal, 1e-4)[..., None]
    return np.clip(base_d + (base_s - base_d) * (metal ** 2)[..., None], 0, 1), metal, 1 - gloss

new_images, new_textures, remap = [], [], {}
def add_image(arr, name, alpha=False):
    ext = 'png' if alpha else 'jpg'; path = f'textures/{name}.{ext}'
    im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(os.path.join(root, path), **({} if alpha else {'quality': 92}))
    new_images.append({'uri': path}); new_textures.append({'source': len(new_images) - 1, 'sampler': 0}); return len(new_textures) - 1
def keep(i):  # copy an existing texture (normal / emissive / occlusion) reference
    if i not in remap:
        new_images.append({'uri': old_images[old_textures[i]['source']]['uri']}); new_textures.append({'source': len(new_images) - 1, 'sampler': 0}); remap[i] = len(new_textures) - 1
    return remap[i]

for k, m in enumerate(g['materials']):
    sg = m.get('extensions', {}).get('KHR_materials_pbrSpecularGlossiness')
    if not sg: continue
    name = (m.get('name') or f'mat{k}').replace(' ', '_')
    dfac = np.array(sg.get('diffuseFactor', [1, 1, 1, 1]), dtype=np.float32); sfac = np.array(sg.get('specularFactor', [1, 1, 1]), dtype=np.float32); gfac = sg.get('glossinessFactor', 1.0)
    has_d, has_s = 'diffuseTexture' in sg, 'specularGlossinessTexture' in sg
    pbr = {}
    if has_d or has_s:
        size = None
        if has_d: d = load(sg['diffuseTexture']['index'], 'RGBA'); size = d.shape[0]
        if has_s: sgt = load(sg['specularGlossinessTexture']['index'], 'RGBA', size); size = size or sgt.shape[0]
        if not has_d: d = np.ones((size, size, 4), np.float32)
        if not has_s: sgt = np.ones((size, size, 4), np.float32)
        dif = lin(d[..., :3]) * dfac[:3]; alpha = d[..., 3] * dfac[3]
        spec = lin(sgt[..., :3]) * sfac; gloss = sgt[..., 3] * gfac
        base, metal, rough = convert(dif, spec, gloss)
        ao = np.ones_like(rough)
        if 'occlusionTexture' in m: ao = load(m['occlusionTexture']['index'], 'L', size)
        has_alpha = m.get('alphaMode') in ('BLEND', 'MASK')
        pbr['baseColorTexture'] = {'index': add_image(np.dstack([srgb(base), alpha]) if has_alpha else srgb(base), f'{name}_base', has_alpha)}
        ai = add_image(np.stack([ao, rough, metal], -1), f'{name}_arm')
        pbr['metallicRoughnessTexture'] = {'index': ai}; pbr['metallicFactor'] = 1.0; pbr['roughnessFactor'] = 1.0
        m['occlusionTexture'] = {'index': ai}
        print(name, 'metal %.2f rough %.2f alpha %s' % (metal.mean(), rough.mean(), has_alpha))
    else:  # factors only
        base, metal, rough = convert(dfac[None, None, :3], sfac[None, None, :], np.array([[gfac]]))
        pbr = {'baseColorFactor': list(map(float, list(base[0, 0]) + [float(dfac[3])])), 'metallicFactor': float(metal[0, 0]), 'roughnessFactor': float(rough[0, 0])}
        m.pop('occlusionTexture', None)
        print(name, 'factors only', pbr)
    if 'normalTexture' in m: m['normalTexture']['index'] = keep(m['normalTexture']['index'])
    if 'emissiveTexture' in m: m['emissiveTexture']['index'] = keep(m['emissiveTexture']['index'])
    m.pop('extensions'); m['pbrMetallicRoughness'] = pbr

g['images'] = new_images; g['textures'] = new_textures
g['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
g['extensionsUsed'] = [e for e in g.get('extensionsUsed', []) if e != 'KHR_materials_pbrSpecularGlossiness']
if not g['extensionsUsed']: g.pop('extensionsUsed')
g.pop('extensionsRequired', None)
out = os.path.join(root, os.path.splitext(os.path.basename(src))[0] + '_mr.gltf')
json.dump(g, open(out, 'w')); print('wrote', out)
