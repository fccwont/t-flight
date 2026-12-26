# Downloads CC0 assets from Poly Haven (polyhaven.com) for the electrician game into assets/electric/.
# Usage: python tools/fetch_electric.py   (skips files already present)
import json, os, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'electric')
MODELS = ['Drill_01', 'flathead_screwdriver', 'screwdrivers_02', 'ladder_sectioned_01', 'wooden_ladder', 'metal_toolbox',
          'metal_tool_chest', 'lightbulb_01', 'pull_chain_light_socket', 'power_box_01', 'utility_box_01', 'caged_hanging_light',
          'flood_lights', 'cardboard_box_01', 'tool_cart', 'cross_pein_hammer', 'wooden_bucket_01',
          # exterior lot dressing (exterior.js)
          'modular_chainlink_fence', 'cement_bag', 'concrete_road_barrier', 'portable_generator', 'propane_tank', 'hand_truck',
          'metal_trash_can', 'plastic_crate_01', 'old_tyre', 'trashbag', 'wooden_crate_01', 'metal_jerrycan', 'industrial_pastic_container',
          'covered_car', 'Barrel_01', 'street_lamp_01', 'tree_stump_01',
          'shrub_02', 'shrub_03', 'shrub_04', 'grass_medium_01', 'grass_medium_02', 'weed_plant_02', 'nettle_plant', 'fern_02', 'dandelion_01']
TEXTURES = ['plywood', 'oriented_strand_board', 'rough_wood', 'wood_planks', 'concrete_floor_02', 'brushed_concrete',
            'raw_plank_wall', 'wooden_planks', 'dirt', 'aerial_grass_rock',
            # exterior ground (exterior.js)
            'gravel_floor_02', 'asphalt_02', 'concrete_pavement', 'brown_mud_03', 'grass_path_2', 'leafy_grass']
HIRES = {'plywood', 'oriented_strand_board', 'rough_wood', 'concrete_floor_02', 'wood_planks'}
RES = '1k'
UA = {'User-Agent': 'Mozilla/5.0 t-engine-fetch'}
def get(url, dst):
    if os.path.exists(dst): return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(dst, 'wb') as o: o.write(r.read())
def api(id):
    with urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/' + id, headers=UA)) as r: return json.load(r)
# Poly Haven's 1k jpg glTFs lose the leaf/wire cut-outs (the diffuse is "diff-alpha" merged only in the png export):
# download the separate alpha map and bake an RGBA png for every image a MASK/BLEND material uses as base colour.
def fix_alpha(m, f, d):
    gp = os.path.join(d, m + '.gltf')
    g = json.load(open(gp))
    cut = set()
    for mat in g.get('materials', []):
        if mat.get('alphaMode', 'OPAQUE') == 'OPAQUE': continue
        t = mat.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if t is not None: cut.add(g['textures'][t['index']]['source'])
    changed = False
    for key in f:
        if not key.lower().endswith('alpha') or RES not in f[key] or 'jpg' not in f[key][RES]: continue
        pre = key[:-5].rstrip('_')
        stem = f'{m}_{pre}' if pre else m
        diff_rel = f'textures/{stem}_diff_{RES}.jpg'
        for i, img in enumerate(g.get('images', [])):
            if img.get('uri') != diff_rel or i not in cut: continue
            from PIL import Image
            ap = os.path.join(d, 'textures', f'{stem}_alpha_{RES}.jpg')
            get(f[key][RES]['jpg']['url'], ap)
            png_rel = diff_rel[:-4] + '.png'
            if not os.path.exists(os.path.join(d, png_rel)):
                rgb = Image.open(os.path.join(d, diff_rel)).convert('RGB')
                rgb.putalpha(Image.open(ap).convert('L').resize(rgb.size))
                rgb.save(os.path.join(d, png_rel), optimize=True)
            img['uri'], img['mimeType'] = png_rel, 'image/png'
            changed = True
            print('  alpha baked', png_rel)
    if changed: json.dump(g, open(gp, 'w'))
for m in MODELS:
    try: g = api(m)['gltf'][RES]['gltf']
    except Exception as e: print('skip model', m, e); continue
    d = os.path.join(ROOT, 'models', m)
    get(g['url'], os.path.join(d, m + '.gltf'))
    for rel, f in g['include'].items(): get(f['url'], os.path.join(d, rel))
    fix_alpha(m, api(m), d)
    print('model', m, flush=True)
for t in TEXTURES:
    try: f = api(t)
    except Exception as e: print('skip tex', t, e); continue
    res = '2k' if t in HIRES else RES
    for key, suf in [('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm'), ('Rough', 'rough'), ('AO', 'ao')]:
        if key in f and res in f[key]:
            if suf in ('rough', 'ao') and 'arm' in f: continue
            get(f[key][res]['jpg']['url'], os.path.join(ROOT, 'textures', f'{t}_{suf}.jpg'))
    print('tex', t, [k for k in f.keys() if k in ('Diffuse','nor_gl','arm','Rough','AO')], flush=True)
