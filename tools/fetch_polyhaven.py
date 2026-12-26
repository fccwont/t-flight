# Downloads CC0 assets from Poly Haven (polyhaven.com) into assets/house/.
# Usage: python tools/fetch_polyhaven.py   (skips files already present)
import json, os, sys, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'house')
MODELS = ['sofa_03', 'modern_arm_chair_01', 'modern_coffee_table_01', 'side_table_01', 'Television_02', 'television_02',
          'wooden_display_shelves_01', 'potted_plant_02', 'pachira_aquatica_01', 'calathea_orbifolia_01', 'modern_ceiling_lamp_01',
          'decorative_book_set_01', 'book_encyclopedia_set_01', 'mantel_clock_01', 'wall_clock', 'ornate_mirror_01',
          'horse_statue_01', 'brass_vase_03', 'ceramic_pot', 'dining_table', 'dining_chair_02', 'tea_set_01', 'wooden_bowl_01',
          'lemon', 'vintage_electric_kettle', 'jug_01', 'wooden_cutting_board', 'GothicBed_01', 'ClassicNightstand_01',
          'drawer_cabinet', 'alarm_clock_01', 'desk_lamp_arm_01', 'Chandelier_02', 'ceiling_fan', 'modern_wooden_cabinet',
          'Ottoman_01', 'wine_bottles_01', 'brass_pot_01', 'croissant', 'potted_plant_04', 'vintage_suitcase', 'chess_set',
          'shrub_01', 'shrub_02', 'shrub_04',
          'potted_plant_01', 'ceramic_vase_01', 'ceramic_vase_02', 'ceramic_vase_03', 'ceramic_vase_04', 'mid_century_lounge_chair',
          'wicker_basket_01', 'planter_pot_clay', 'wooden_bowl_02', 'brass_candleholders', 'marble_bust_01']
TEXTURES = ['herringbone_parquet', 'white_plaster_02', 'marble_tiles', 'wood_floor', 'fabric_pattern_07', 'plastered_wall_04',
            'large_grey_tiles', 'poly_wool_herringbone', 'dark_wooden_planks', 'marble_01', 'oak_wood_planks', 'long_white_tiles',
            'wool_boucle', 'velour_velvet', 'rough_linen', 'cotton_jersey', 'knitted_fleece', 'leather_white', 'terry_cloth', 'waffle_pique_cotton']
# Big / close-up surfaces get 2k maps.
HIRES = {'herringbone_parquet', 'wood_floor', 'marble_01', 'oak_wood_planks', 'wool_boucle', 'velour_velvet', 'rough_linen', 'knitted_fleece'}
RES = '1k'
UA = {'User-Agent': 'Mozilla/5.0 t-engine-fetch'}
def get(url, dst):
    if os.path.exists(dst): return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(dst, 'wb') as o: o.write(r.read())
def api(id):
    with urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/' + id, headers=UA)) as r: return json.load(r)
for m in MODELS:
    try: g = api(m)['gltf'][RES]['gltf']
    except Exception as e: print('skip model', m, e); continue
    d = os.path.join(ROOT, 'models', m)
    get(g['url'], os.path.join(d, m + '.gltf'))
    for rel, f in g['include'].items(): get(f['url'], os.path.join(d, rel))
    print('model', m)
for t in TEXTURES:
    try: f = api(t)
    except Exception as e: print('skip tex', t, e); continue
    res = '2k' if t in HIRES else RES
    for key, suf in [('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm')]:
        dst = os.path.join(ROOT, 'textures', f'{t}_{suf}.jpg')
        mark = dst + '.' + res
        if res != RES and not os.path.exists(mark) and os.path.exists(dst): os.remove(dst)
        if key in f and res in f[key]:
            get(f[key][res]['jpg']['url'], dst)
            if res != RES: open(mark, 'w').close()
    print('tex', t)
