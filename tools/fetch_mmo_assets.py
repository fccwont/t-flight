# Downloads the CC0 asset pack for T-Realm HD into assets/mmo/ (Poly Haven + ambientCG), converts every texture set to
# the Poly Haven naming the client expects (<name>_diff.jpg sRGB, _nor.jpg OpenGL, _arm.jpg AO/Rough/Metal, optional _disp.jpg
# height and _alpha.jpg opacity), measures the glTF models, and (re)writes assets/mmo/MANIFEST.md + CREDITS.md.
#   python tools/fetch_mmo_assets.py              fetch everything that is missing (idempotent; re-run any time)
#   python tools/fetch_mmo_assets.py textures     only the texture sets   (also: models | hdris | manifest | sheets)
#   python tools/fetch_mmo_assets.py sheets       contact sheets of what is on disk -> _shots/mmo_hd/assets/*.png
# Picks were made by browsing https://api.polyhaven.com/assets?t=... and the ambientCG v2 API and checking contact sheets.
import io, json, math, os, struct, sys, tempfile, time, urllib.request, zipfile, zlib
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
OUT = os.path.join(ROOT, 'assets', 'mmo')
TEX, MOD, HDR = (os.path.join(OUT, d) for d in ('textures', 'models', 'hdri'))
SHOTS = os.path.join(ROOT, '_shots', 'mmo_hd', 'assets')
CACHE = os.path.join(tempfile.gettempdir(), 'mmo_fetch_cache')   # zips / API json (outside the repo)
STATE = os.path.join(OUT, '.fetch_state.json')                   # what each output was built from (re-fetch on change)
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'}

# ------------------------------------------------------------------ the pick list
# (out name, source 'ph'|'acg', source id, res, flags, intended use).  flags: d = also _disp.jpg, a = alpha (_alpha.jpg),
# c = clean alpha (drop big solid non-foliage islands), m = metal (keep metalness), s=<metres> override for the repeat size when the source has no dimensions.
TEXTURES = [
    # --- terrain grounds
    ('cobble',          'ph',  'cobblestone_05',          '2k', 'd',  'town streets & square: irregular medieval setts with muddy joints'),
    ('cobble_dark',     'ph',  'cobblestone_floor_06',    '1k', 'd',  'darker, wetter irregular cobbles (alleys, castle yard, variation)'),
    ('cobble_mossy',    'ph',  'mossy_cobblestone',       '1k', 'd',  'old overgrown cobbles (edges of town, ruins)'),
    ('mud',             'ph',  'brown_mud_02',            '2k', 'd',  'main wet mud ground (village outskirts, puddle areas)'),
    ('mud_tracks',      'ph',  'muddy_tracks',            '2k', 'd',  'muddy cart road with wheel ruts / tracks'),
    ('dirt_path',       'ph',  'stony_dirt_path',         '1k', 'd',  'dark stony forest trail'),
    ('forest_floor',    'ph',  'forest_leaves_04',        '2k', 'd',  'forest floor: needles, twigs, broken leaves (pine forest)'),
    ('forest_leaves',   'ph',  'forest_leaves_02',        '1k', 'd',  'forest floor variation: leaf litter mixed with moss/grass'),
    ('grass',           'acg', 'Grass004',                '2k', 'd',  'wild meadow grass ground (dry-green, main grass layer)'),
    ('grass_dark',      'acg', 'Grass002',                '1k', 'd',  'darker lush grass ground (variation / damp areas)'),
    ('moss',            'acg', 'Moss002',                 '1k', 'ds=1.0', 'moss carpet (rock tops, roofs, forest patches)'),
    ('cliff',           'ph',  'mossy_rock',              '2k', 'd',  'rock cliff face: grey stone with lichen (cliffs, big rocks)'),
    ('rock_dark',       'ph',  'dark_rock',               '1k', 'd',  'dark layered wet rock (cliff variation, riverbanks, night)'),
    ('gravel',          'ph',  'rocky_gravel',            '1k', 'd',  'coarse angular gravel (road shoulders, quarry, castle yard)'),
    ('pebbles',         'ph',  'ganges_river_pebbles',    '1k', 'd',  'pebble beach / river shore'),
    ('river_stones',    'ph',  'large_pebbles',           '1k', 'd',  'large rounded river stones (riverbed under water)'),
    # --- buildings
    ('daub',            'ph',  'worn_mossy_plasterwall',  '1k', '',   'aged dirty lime plaster / daub between timber framing'),
    ('daub_clay',       'ph',  'clay_plaster',            '1k', '',   'brown clay daub (poorer houses, barns)'),
    ('timber',          'ph',  'rough_wood',              '1k', '',   'weathered timber beams (half-timbering, posts) - close grain'),
    ('planks',          'ph',  'weathered_planks',        '1k', '',   'old grey weathered planks (walls, fences, floors, docks)'),
    ('planks_brown',    'ph',  'weathered_brown_planks',  '1k', '',   'brown worn planks (floors, crates, stalls)'),
    ('door_wood',       'ph',  'wooden_gate',             '1k', '',   'dark boarded door / gate with iron straps'),
    ('roof_shingle',    'acg', 'WoodSiding010',           '1k', '',   'weathered wooden roof shingles with moss'),
    ('roof_clay',       'ph',  'clay_roof_tiles_02',      '1k', '',   'clay roof tiles (richer houses)'),
    ('roof_slate',      'ph',  'roof_slates_02',          '1k', '',   'grey slate roof (keep, church, stone houses)'),
    ('thatch',          'acg', 'ThatchedRoof001A',        '1k', 's=2.0', 'straw thatch roof (farm houses, barns)'),
    ('stone_blocks',    'ph',  'stone_wall_04',           '1k', 'd',  'grey dressed stone blocks (castle walls, towers)'),
    ('stone_rubble',    'ph',  'castle_wall_slates',      '1k', 'd',  'rough rubble stone wall (town wall, ruins)'),
    ('fieldstone',      'ph',  'rock_wall_10',            '1k', 'd',  'dark dry-stacked fieldstone (house foundations, field walls)'),
    ('castle_brick',    'ph',  'castle_brick_01',         '1k', 'd',  'old buff castle brick'),
    ('ashlar',          'ph',  'medieval_blocks_03',      '1k', 'd',  'large worn ashlar blocks (keep, bridge, well)'),
    # --- characters
    ('steel_dark',      'acg', 'Metal046A',               '2k', 'ms=0.6', 'knight: blackened hammered steel plate (main armour)'),
    ('steel_worn',      'acg', 'Metal059C',               '2k', 'ms=0.6', 'knight: worn bright steel with pitting (edges, helm, blade)'),
    ('steel_plate',     'ph',  'metal_plate_02',          '1k', 'm',  'worn dark iron plate with seams (ironwork, shields, doors)'),
    ('rust',            'ph',  'rusty_metal_04',          '1k', 'm',  'dark flaking rust (old iron, skeleton armour, chains)'),
    ('chainmail',       'acg', 'Chainmail004',            '1k', 'mas=0.15', 'chainmail rings with opacity (mail skirt / coif); tile densely'),
    ('chainmail_fine',  'acg', 'Chainmail002',            '1k', 'mas=0.3', 'fine chainmail mesh with opacity (distant / small mail)'),
    ('wool',            'ph',  'poly_wool_herringbone',   '1k', '',   'dark heavy wool (knight skirt / surcoat / cloaks) - tint'),
    ('burlap',          'ph',  'hessian_380',             '1k', '',   'coarse burlap / hessian (sacks, peasant clothes)'),
    ('linen',           'ph',  'rough_linen',             '1k', '',   'rough linen (shirts, banners, tents) - tint'),
    ('leather_brown',   'ph',  'brown_leather',           '1k', '',   'dark brown leather (belts, straps, boots, saddles)'),
    ('leather_black',   'acg', 'Leather026',              '1k', 's=0.5', 'black leather (knight straps, gloves, sword grip)'),
    # --- nature
    ('bark_pine',       'ph',  'pine_bark',               '1k', '',   'pine / fir trunk bark'),
    ('bark_oak',        'ph',  'bark_brown_02',           '1k', '',   'oak / broadleaf trunk bark'),
    ('leaves_conifer',  'acg', 'LeafSet019',              '1k', 'as=0.4', 'conifer twig sprays (alpha cards for pines / firs)'),
    ('leaves_oak',      'acg', 'LeafSet016',              '1k', 'as=0.4', 'oak leaves (alpha cards)'),
    ('leaves_broad',    'acg', 'LeafSet024',              '1k', 'a',  'green broadleaf leaves (alpha cards for bushes / trees)'),
    ('leaves_dry',      'acg', 'LeafSet012',              '1k', 'as=0.4', 'dry brown oak leaves (ground scatter decals)'),
    ('pine_needles',    'acg', 'PineNeedles001',          '1k', 'as=0.3', 'loose pine needles (alpha; ground decals / small twigs)'),
    ('grass_blades',    'acg', 'Foliage001',              '1k', 'as=0.5', 'grass blades (alpha strip for 3D grass cards)'),
    ('grass_mixed',     'acg', 'Foliage006',              '1k', 'as=0.5', 'mixed grass blades + stems (alpha, wild grass cards)'),
    ('grass_seeds',     'acg', 'Foliage002',              '1k', 'as=0.5', 'wild grass seed heads (alpha, meadow variation)'),
    # --- foliage atlases taken from Poly Haven tree / plant models ('phm': '<model id>:<map prefix>[:<diffuse key>]').
    #     The full models are far too heavy (8-17 M tris), but their photoscanned branch cards are exactly what
    #     procedural trees need: UV 0..1 = one atlas, alpha in _alpha.jpg.
    ('fir_twig',        'phm', 'fir_tree_01:twig_',       '2k', 'a',  'fir branch-spray atlas (alpha cards for fir / spruce crowns) - best conifer card'),
    ('pine_twig',       'phm', 'pine_tree_01:twig_',      '1k', 'ac2',  'pine needle-tuft atlas (alpha cards for Scots-pine crowns)'),
    ('fir_bark',        'phm', 'fir_tree_01:bark_',       '1k', '',   'fir trunk bark matching fir_twig (tiles along the trunk)'),
    # (fir_sapling twigs = nearly empty atlas, tree_small_02 leaves = leaves fused with opaque filler -> both dropped)
    ('grass_clump',     'phm', 'grass_medium_01::Diffuse', '1k', 'a', 'photoscanned grass-blade atlas (alpha; 3D grass cards, green)'),
    ('grass_clump_dry', 'phm', 'grass_medium_01::dry_diff', '1k', 'a', 'same atlas, dry / autumn colour (mix with grass_clump)'),
]

# (id, use).  Poly Haven glTF with 1k textures -> assets/mmo/models/<id>/<id>.gltf
MODELS = [
    # rocks
    ('boulder_01', 'large lichen boulder (hero rock, ~1.8 m)'), ('rock_face_01', 'rock face / cliff chunk ~7 m'),
    ('rock_face_02', 'rock face / cliff chunk ~5 m'), ('mountainside', 'big cliff/outcrop piece ~10 m'),
    ('rock_moss_set_01', 'set of mossy rocks (pick child nodes)'), ('rock_moss_set_02', 'set of mossy rocks (pick child nodes)'),
    ('namaqualand_boulder_02', 'boulder pile ~2.5 m'), ('namaqualand_boulder_05', 'flat boulder ~1.4 m'),
    ('rock_07', 'small stone 0.3 m (scatter; scales up well to 2-3 m)'), ('stone_01', 'pebble 0.15 m (scatter)'), ('rock_09', 'flat brown pebble 0.14 m (scatter; scale x8-15 for a flat slab rock)'),
    # trees / wood / plants
    ('dead_tree_trunk', 'fallen log ~3 m'), ('dead_tree_trunk_02', 'dead fallen trunk with branches ~4 m'),
    ('tree_stump_01', 'mossy tree stump'), ('tree_stump_02', 'tree stump'), ('dry_branches_medium_01', 'dry branches (forest floor)'),
    # (fir_sapling = 433k tris / 25 MB dropped: use the fir_twig atlas for young firs)
    ('fern_02', 'fern clump (cheap, 6k tris)'), ('nettle_plant', 'nettle plants'), ('weed_plant_02', 'weeds'),
    ('shrub_03', 'small shrub'),
    # (grass_medium_01/02 = 1.0-1.6 M tris and moss_01 = 246k tris were dropped: unusable in a game; their atlas is grass_clump)
    # village props
    ('wine_barrel_01', 'wooden barrel'), ('wooden_barrels_01', 'barrels + broken barrel parts set'),
    ('wooden_crate_01', 'wooden crate'), ('wooden_crate_02', 'long wooden crate'), ('treasure_chest', 'iron-bound chest'),
    ('stone_fire_pit', 'stone ring fire pit (campfire base)'), ('wooden_bucket_01', 'wooden bucket with handle'),
    ('wooden_bucket_02', 'wooden tub / half barrel'), ('wooden_lantern_01', 'wooden lantern (hand / hanging)'),
    ('lantern_chandelier_01', 'wrought-iron hanging lantern (street / tavern)'), ('WoodenTable_01', 'rough plank table / bench'),
    ('small_wooden_table_01', 'small table'), ('wooden_stool_01', 'stool'),
    ('wooden_stool_02', 'rustic stool'), ('folding_wooden_stool', 'trestle stool'), ('WoodenChair_01', 'gothic high-back chair (throne)'),
    ('spinning_wheel_01', 'spinning wheel'), ('wicker_basket_02', 'wicker basket'), ('ceramic_pot', 'earthenware pot'),
    ('planter_pot_clay', 'clay pot'), ('carved_wooden_plate', 'wooden plate'), ('wooden_spoon', 'wooden spoon'),
    ('brass_goblets', 'goblets'), ('wooden_ladder', 'wooden ladder'), ('gothic_statue', 'gothic king statue - metallic silver/gold material: re-tint to weathered bronze / stone for a square'),
    ('large_castle_door', 'arched castle double door ~3 m'), ('large_iron_gate', 'wrought-iron gate'),
    ('modular_fort_01', 'modular fort walls / towers kit (pick child nodes)'),
    ('modular_wooden_pier', 'modular wooden pier / jetty kit: planks + poles (river docks, boardwalks; pick child nodes)'),
    # tools & weapons
    ('wooden_axe', 'axe'), ('wooden_axe_02', 'axe'), ('wooden_axe_03', 'felling axe'), ('picke_dirty_01', 'pickaxe'),
    ('rusted_spade_01', 'spade'), ('handsaw_wood', 'saw'), ('cross_pein_hammer', 'blacksmith hammer'),
    ('kite_shield', 'kite shield'), ('antique_estoc', 'long sword (estoc)'), ('ornate_medieval_dagger', 'dagger'),
    ('ornate_medieval_mace', 'mace'), ('ornate_war_hammer', 'war hammer'),
]

# (out name, Poly Haven id, use)  -> assets/mmo/hdri/<name>.hdr (2k)
HDRIS = [
    ('night_moon', 'kloppenheim_02_puresky', 'moonlit hazy night sky (tod=night env / sky)'),
    ('night_moonrise', 'qwantani_moonrise_puresky', 'blue moonrise night sky, brighter (night variation)'),
    ('storm', 'overcast_soil_puresky', 'heavy grey stormy overcast (rain / tod=overcast)'),
    ('dusk', 'belfast_sunset_puresky', 'dramatic cloudy dusk with low sun glow (tod=dusk)'),
    ('forest_fog', 'misty_pines', 'foggy pine forest (ground-level ambience / reflections)'),
]

# ------------------------------------------------------------------ helpers
# Direct connection first (a stale Windows system proxy must not break the fetch), then the system proxy settings.
OPENERS = [urllib.request.build_opener(urllib.request.ProxyHandler({})), urllib.request.build_opener()]
def http(url, tries=4):
    for k in range(tries):
        for op in OPENERS:
            try:
                with op.open(urllib.request.Request(url, headers=UA), timeout=120) as r: return r.read()
            except Exception as e: err = e
        time.sleep(2 + 3 * k)
    raise err

def cached(url, name):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        os.makedirs(CACHE, exist_ok=True)
        data = http(url); open(p + '.part', 'wb').write(data); os.replace(p + '.part', p)
    return p

def save_url(url, dst):
    if os.path.exists(dst): return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    data = http(url); open(dst + '.part', 'wb').write(data); os.replace(dst + '.part', dst)

_ph = {}
def ph_files(i):
    if i not in _ph: _ph[i] = json.load(open(cached('https://api.polyhaven.com/files/' + i, 'ph_files_' + i + '.json'), encoding='utf-8'))
    return _ph[i]
_phcat = {}
def ph_info(i):
    if i not in _phcat: _phcat[i] = json.load(open(cached('https://api.polyhaven.com/info/' + i, 'ph_info_' + i + '.json'), encoding='utf-8'))
    return _phcat[i]

def flagval(flags, key):
    i = flags.find(key + '=')
    if i < 0: return None
    j = i + len(key) + 1; k = j
    while k < len(flags) and (flags[k].isdigit() or flags[k] == '.'): k += 1
    return float(flags[j:k])

def load_state():
    try: return json.load(open(STATE, encoding='utf-8'))
    except Exception: return {}
def save_state(s): json.dump(s, open(STATE, 'w', encoding='utf-8'), indent=1, sort_keys=True)

def jpg_save(im, dst, q=90):
    im.save(dst + '.part.jpg', 'JPEG', quality=q, optimize=True); os.replace(dst + '.part.jpg', dst)

def dilate_rgb(rgb, alpha, steps=24):
    """Bleed leaf colour into the transparent background so mipmaps / filtering do not produce dark halos."""
    import numpy as np
    c = np.asarray(rgb, dtype=np.float32); a = (np.asarray(alpha, dtype=np.float32) / 255.0 > 0.5).astype(np.float32)
    w = a.copy(); acc = c * w[..., None]
    for _ in range(steps):
        if w.min() > 0: break
        sh = lambda x, dy, dx: np.roll(np.roll(x, dy, 0), dx, 1)
        nw = sum(sh(w, dy, dx) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        nacc = sum(sh(acc, dy, dx) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        fill = (w == 0) & (nw > 0)
        acc[fill] = nacc[fill] / nw[fill][:, None]; w[fill] = 1
    acc[w == 0] = (c * a[..., None]).sum((0, 1)) / max(1, a.sum())
    from PIL import Image
    return Image.fromarray(np.clip(acc, 0, 255).astype('uint8'), 'RGB')

# ------------------------------------------------------------------ textures
def fetch_ph_texture(name, sid, res, flags):
    f = ph_files(sid)
    def pick(key):
        if key not in f: return None
        r = res if res in f[key] else min(f[key], key=lambda x: abs(int(x[:-1]) - int(res[:-1])))
        return f[key][r]['jpg']['url'] if 'jpg' in f[key][r] else None
    out = {}
    for key, suf in [('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm')] + ([('Displacement', 'disp')] if 'd' in flags else []):
        u = pick(key)
        if not u and suf == 'arm': pack_arm_from_parts(name, pick('AO'), pick('Rough'), pick('Metal')); out[suf] = 'packed'; continue
        if not u: print('  ! no', key, 'for', sid); continue
        dst = os.path.join(TEX, f'{name}_{suf}.jpg')
        if suf == 'disp' and res == '2k':   # height only drives blending -> 1k is plenty
            u = pick_res(f, 'Displacement', '1k') or u
        save_url(u, dst); out[suf] = u
    return out

def pick_res(f, key, res):
    try: return f[key][res]['jpg']['url']
    except Exception: return None

def pack_arm_from_parts(name, ao, rough, metal):
    from PIL import Image
    ld = lambda u: Image.open(io.BytesIO(http(u))).convert('L') if u else None
    r, g, b = ld(ao), ld(rough), ld(metal)
    size = (g or r).size
    r = r.resize(size) if r else Image.new('L', size, 255); b = b.resize(size) if b else Image.new('L', size, 0)
    jpg_save(Image.merge('RGB', (r, g.resize(size) if g else Image.new('L', size, 200), b)), os.path.join(TEX, f'{name}_arm.jpg'))

def fetch_acg_texture(name, sid, res, flags):
    from PIL import Image
    R = res.upper()
    zp = cached(f'https://ambientcg.com/get?file={sid}_{R}-JPG.zip', f'{sid}_{R}-JPG.zip')
    z = zipfile.ZipFile(zp)
    def member(tag):
        for n in z.namelist():
            if n.lower().endswith(('_' + tag + '.jpg').lower()): return Image.open(io.BytesIO(z.read(n)))
        return None
    col, nor, rough, ao, met, disp, op = (member(t) for t in ('Color', 'NormalGL', 'Roughness', 'AmbientOcclusion', 'Metalness', 'Displacement', 'Opacity'))
    if col is None: raise RuntimeError('no colour map in ' + zp)
    size = col.size
    col = col.convert('RGB')
    if 'a' in flags and op is not None:
        op = op.convert('L').resize(size)
        col = dilate_rgb(col, op)
        jpg_save(op, os.path.join(TEX, f'{name}_alpha.jpg'), 92)
    jpg_save(col, os.path.join(TEX, f'{name}_diff.jpg'))
    if nor is not None: jpg_save(nor.convert('RGB').resize(size), os.path.join(TEX, f'{name}_nor.jpg'), 92)
    L = lambda im, d: im.convert('L').resize(size) if im is not None else Image.new('L', size, d)
    jpg_save(Image.merge('RGB', (L(ao, 255), L(rough, 200), L(met, 0) if 'm' in flags else Image.new('L', size, 0))), os.path.join(TEX, f'{name}_arm.jpg'))
    if 'd' in flags and disp is not None:
        d = disp.convert('L'); d = d.resize((min(1024, size[0]), min(1024, size[1])), Image.LANCZOS)
        jpg_save(d, os.path.join(TEX, f'{name}_disp.jpg'))

def fetch_phm_texture(name, sid, res, flags):
    """Component maps of a Poly Haven *model* (e.g. the twig atlas of fir_tree_01) -> one texture set."""
    from PIL import Image
    mid, pre, *dk = sid.split(':')
    f = ph_files(mid)
    dkey = dk[0] if dk and dk[0] else (pre + 'diff' if pre else 'Diffuse')
    keys = {'diff': dkey, 'nor': pre + 'nor_gl', 'arm': pre + 'arm', 'alpha': pre + 'alpha' if pre else 'Alpha',
            'disp': pre + 'disp' if pre else 'Displacement'}
    def get(suf):
        k = keys[suf]
        if k not in f: return None
        r = res if res in f[k] else sorted(f[k], key=lambda x: abs(int(x[:-1]) - int(res[:-1])))[0]
        return Image.open(io.BytesIO(http(f[k][r]['jpg']['url'])))
    col = get('diff').convert('RGB'); size = col.size
    if 'a' in flags:
        a = get('alpha').convert('L').resize(size, Image.LANCZOS)
        if 'c' in flags: a = clean_alpha(a)
        col = dilate_rgb(col, a, 48)
        jpg_save(a, os.path.join(TEX, f'{name}_alpha.jpg'), 92)
    jpg_save(col, os.path.join(TEX, f'{name}_diff.jpg'))
    for suf in ('nor', 'arm') + (('disp',) if 'd' in flags else ()):
        im = get(suf)
        if im is None:
            if suf == 'arm': im = Image.merge('RGB', (Image.new('L', size, 255), Image.new('L', size, 200), Image.new('L', size, 0)))
            else: print('  ! no', keys[suf], 'for', sid); continue
        jpg_save(im.convert('L' if suf == 'disp' else 'RGB').resize(size, Image.LANCZOS), os.path.join(TEX, f'{name}_{suf}.jpg'), 92)

def tex_files(name, flags):
    fs = ['diff', 'nor', 'arm'] + (['disp'] if 'd' in flags else []) + (['alpha'] if 'a' in flags else [])
    return [os.path.join(TEX, f'{name}_{s}.jpg') for s in fs]

def do_textures():
    os.makedirs(TEX, exist_ok=True)
    st = load_state()
    def one(t):
        name, src, sid, res, flags, use = t
        key = f'{src}:{sid}:{res}:{flags}'
        files = tex_files(name, flags)
        if st.get('tex:' + name) == key and all(os.path.exists(p) for p in files): return name, 'ok'
        for p in files:   # source or resolution changed -> rebuild
            if st.get('tex:' + name) not in (None, key) and os.path.exists(p): os.remove(p)
        try:
            {'ph': fetch_ph_texture, 'phm': fetch_phm_texture, 'acg': fetch_acg_texture}[src](name, sid, res, flags)
            st['tex:' + name] = key
            return name, 'fetched'
        except Exception as e:
            return name, 'FAILED ' + repr(e)
    with ThreadPoolExecutor(4) as ex:
        for name, r in ex.map(one, TEXTURES): print('tex', name.ljust(16), r)
    save_state(st)

# ------------------------------------------------------------------ models
def do_models():
    def one(m):
        i, use = m
        try:
            g = ph_files(i)['gltf']['1k']['gltf']
            d = os.path.join(MOD, i)
            for rel, f in g['include'].items(): save_url(f['url'], os.path.join(d, rel))
            save_url(g['url'], os.path.join(d, i + '.gltf'))   # last, so a present .gltf means a complete download
            return i, 'ok'
        except Exception as e: return i, 'FAILED ' + repr(e)
    with ThreadPoolExecutor(4) as ex:
        for i, r in ex.map(one, MODELS): print('model', i.ljust(24), r)

def do_hdris():
    os.makedirs(HDR, exist_ok=True)
    for name, i, use in HDRIS:
        try: save_url(ph_files(i)['hdri']['2k']['hdr']['url'], os.path.join(HDR, name + '.hdr')); print('hdri', name, 'ok')
        except Exception as e: print('hdri', name, 'FAILED', e)

# ------------------------------------------------------------------ glTF measuring (bounds in metres, triangles)
def _mat(n):
    if 'matrix' in n: return n['matrix']
    t = n.get('translation', [0, 0, 0]); x, y, z, w = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]
    for c in range(3):
        for r in range(3): m[r + 4 * c] *= s[c]
    m[12], m[13], m[14] = t
    return m
def _mul(a, b): return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4)]
def _app(m, p): return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]

def measure(path):
    g = json.load(open(path, encoding='utf-8'))
    N, A = g['nodes'], g['accessors']
    lo, hi, tris, parts = [math.inf] * 3, [-math.inf] * 3, [0], []
    def mesh_tris(mi):
        t = 0
        for p in g['meshes'][mi]['primitives']:
            t += (A[p['indices']]['count'] if 'indices' in p else A[p['attributes']['POSITION']]['count']) // 3
        return t
    def walk(i, M, depth, rec):
        n = N[i]; M = _mul(M, _mat(n))
        blo, bhi, bt = [math.inf] * 3, [-math.inf] * 3, 0
        if 'mesh' in n:
            inst = 1
            ext = n.get('extensions', {}).get('EXT_mesh_gpu_instancing')
            if ext: inst = A[list(ext['attributes'].values())[0]]['count']
            bt += mesh_tris(n['mesh']) * inst
            for p in g['meshes'][n['mesh']]['primitives']:
                a = A[p['attributes']['POSITION']]
                for cx in (a['min'][0], a['max'][0]):
                    for cy in (a['min'][1], a['max'][1]):
                        for cz in (a['min'][2], a['max'][2]):
                            q = _app(M, [cx, cy, cz])
                            for k in range(3): blo[k] = min(blo[k], q[k]); bhi[k] = max(bhi[k], q[k])
        for c in n.get('children', []):
            clo, chi, ct = walk(c, M, depth + 1, rec)
            bt += ct
            for k in range(3): blo[k] = min(blo[k], clo[k]); bhi[k] = max(bhi[k], chi[k])
        if rec is not None and depth == 0 and blo[0] != math.inf: rec.append((n.get('name', f'#{i}'), blo, bhi, bt))
        return blo, bhi, bt
    I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    roots = g['scenes'][g.get('scene', 0)]['nodes']
    for r in roots:
        clo, chi, ct = walk(r, I, 0, parts); tris[0] += ct
        for k in range(3): lo[k] = min(lo[k], clo[k]); hi[k] = max(hi[k], chi[k])
    # one root holding several pieces -> report its children instead
    if len(parts) == 1 and len(N[roots[0]].get('children', [])) > 1:
        parts = []
        M0 = _mat(N[roots[0]])
        for c in N[roots[0]]['children']: walk(c, M0, 0, parts)
    exts = sorted(set(g.get('extensionsUsed', [])))
    return lo, hi, tris[0], parts, exts

def dir_size(d):
    return sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(d) for f in fs)

# ------------------------------------------------------------------ manifest / credits
def tex_repeat(t):
    name, src, sid, res, flags, use = t
    s = flagval(flags, 's')
    if src == 'ph':
        try:
            dm = ph_info(sid).get('dimensions')
            if dm: return '%.2f x %.2f m' % (dm[0] / 1000, dm[1] / 1000)
        except Exception: pass
    if src == 'phm': return 'atlas (UV 0..1)'
    if src == 'acg':
        try:
            a = acg_meta().get(sid, {})
            if a.get('dimensionX'): return '%.2f x %.2f m' % (a['dimensionX'] / 100, a['dimensionY'] / 100)
        except Exception: pass
    return ('~%.2f m (est.)' % s) if s else '?'

_acg = None
def acg_meta():
    global _acg
    if _acg is None:
        ids = ','.join(t[2] for t in TEXTURES if t[1] == 'acg')
        p = cached(f'https://ambientcg.com/api/v2/full_json?id={ids}&include=dimensionsData&limit=100', 'acg_meta_%08x.json' % zlib.crc32(ids.encode()))
        _acg = {a['assetId']: a for a in json.load(open(p, encoding='utf-8'))['foundAssets']}
    return _acg

def status():
    have = lambda ts: all(all(os.path.exists(p) for p in tex_files(t[0], t[4])) for t in ts)
    core_ok = have([t for t in TEXTURES if t[1] != 'phm'])   # the ground / building / character sets other agents wait for
    tex_ok = core_ok and have(TEXTURES)
    mod_ok = all(os.path.exists(os.path.join(MOD, i, i + '.gltf')) for i, _ in MODELS)
    hdr_ok = all(os.path.exists(os.path.join(HDR, n + '.hdr')) for n, _, _ in HDRIS)
    return 'complete' if tex_ok and mod_ok and hdr_ok else 'textures-ready' if core_ok else 'downloading'

def write_manifest(force_status=None):
    st = force_status or status()
    L = [f'STATUS: {st}', '', '# T-Realm HD asset manifest', '',
         'All assets are **CC0** (Poly Haven, ambientCG); sources in `CREDITS.md`. Regenerate / complete with',
         '`python tools/fetch_mmo_assets.py` (idempotent). Contact sheets: `_shots/mmo_hd/assets/*.png`.',
         'Visual check in three.js: `assets/mmo/preview.html?set=textures|models|alpha|hdri` (served from the repo root).', '',
         '## Conventions', '',
         '- Textures: `assets/mmo/textures/<name>_diff.jpg` (sRGB colour), `_nor.jpg` (**OpenGL** normal, +Y up), `_arm.jpg`',
         '  (R = AO, G = roughness, B = metalness; non-metals have B = 0), optional `_disp.jpg` (height, linear, 1k) for height-blending',
         '  and `_alpha.jpg` (opacity -> `alphaMap`, colour is edge-dilated so no dark fringes).',
         "  Load with `pbr('<name>', { repeat })` from `engine/assets.js`; metals: `pbr(name, { metal: true })`;",
         "  alpha cards: `{ ...pbr(name), alphaMap: tex('mmo/textures/<name>_alpha.jpg'), alphaTest: 0.5, side: DoubleSide }`.",
         '- **Repeat size** = real-world size of one texture tile. For a ground at UV = world metres: `repeat = 1 / size`.',
         '- Models: `assets/mmo/models/<id>/<id>.gltf` (Poly Haven glTF, 1k textures inside `textures/`). Units are metres, +Y up.',
         '  Bounds below are `min..max` in metres (x, y, z) of the whole scene. Several files are *sets* of pieces: pick',
         "  a child by name (`gltf.scene.getObjectByName('<piece>')`) - the pieces are listed.",
         '- HDRIs: `assets/mmo/hdri/<name>.hdr` (2k equirect RGBE) -> `hdr(path)` + PMREM for `scene.environment`.', '']
    L += ['## Textures', '', '| name | maps | repeat size | res | use | source |', '|---|---|---|---|---|---|']
    for t in TEXTURES:
        name, src, sid, res, flags, use = t
        have = [s for s in ('diff', 'nor', 'arm', 'disp', 'alpha') if os.path.exists(os.path.join(TEX, f'{name}_{s}.jpg'))]
        L.append(f"| `{name}` | {' '.join(have) or '(missing)'} | {tex_repeat(t)} | {res} | {use} | {src_label(src, sid)} |")
    L += ['', 'Older shared sets (CC0) also usable: `assets/textures/{grass,forest,dirt,rock,sand,snow,...}_{diff,nor,rough}.jpg`,',
          '`assets/textures/waternormals.jpg` (water), `assets/house/textures/*` (fabrics, plaster, planks; Poly Haven naming).', '']
    L += ['## Models', '', '| id | path | bounds (m) min .. max | size (m) | tris | MB | use |', '|---|---|---|---|---|---|---|']
    details = []
    f3 = lambda v: ', '.join('%.2f' % x for x in v)
    for i, use in MODELS:
        p = os.path.join(MOD, i, i + '.gltf')
        if not os.path.exists(p): L.append(f'| `{i}` | (missing) | | | | | {use} |'); continue
        lo, hi, tris, parts, exts = measure(p)
        sz = [hi[k] - lo[k] for k in range(3)]
        L.append(f"| `{i}` | `models/{i}/{i}.gltf` | {f3(lo)} .. {f3(hi)} | {' x '.join('%.2f' % x for x in sz)} | {tris:,} | {dir_size(os.path.join(MOD, i)) / 1e6:.1f} | {use}{' (ext: ' + ', '.join(exts) + ')' if exts else ''} |")
        if len(parts) > 1:
            details.append(f'- `{i}`: ' + '; '.join(f"`{n}` {' x '.join('%.2f' % (b[k] - a[k]) for k in range(3))} m {t:,} tris" for n, a, b, t in parts[:14]) + (' ...' if len(parts) > 14 else ''))
    if details: L += ['', '### Pieces inside set files (child name, size x*y*z, tris)', ''] + details
    L += ['', 'Also available (CC0, already in the repo): `assets/house/models/shrub_01|shrub_02|shrub_04` (bushes),',
          '`jug_01`, `wooden_bowl_01/02`, `wicker_basket_01`, `brass_pot_01`, `GothicBed_01`, `ceramic_vase_*` (interiors).',
          'Poly Haven full-size trees (`fir_tree_01` 488 MB / 7.8 M tris, `pine_tree_01` 958 MB / 17 M tris) are far beyond budget;',
          'build trees procedurally with `bark_pine` / `bark_oak` + `leaves_conifer` / `leaves_oak` cards.', '']
    L += ['## HDRIs', '', '| name | path | use | source |', '|---|---|---|---|']
    for n, i, use in HDRIS:
        ok = os.path.exists(os.path.join(HDR, n + '.hdr'))
        L.append(f"| `{n}` | {'`hdri/' + n + '.hdr`' if ok else '(missing)'} | {use} | Poly Haven `{i}` |")
    L += ['', 'Older HDRIs in `assets/hdri/` (clear, day, morning, overcast, sunset) are also CC0.', '']
    extra = os.path.join(OUT, 'MANIFEST_extra.md')
    if os.path.exists(extra): L += [open(extra, encoding='utf-8').read().rstrip(), '']
    total = dir_size(OUT) / 1e6
    L += [f'_Total size of assets/mmo: {total:.0f} MB._', '']
    open(os.path.join(OUT, 'MANIFEST.md.part'), 'w', encoding='utf-8').write('\n'.join(L))
    os.replace(os.path.join(OUT, 'MANIFEST.md.part'), os.path.join(OUT, 'MANIFEST.md'))
    write_credits()
    print('manifest', st, '%.0f MB' % total)

def src_label(src, sid):
    if src == 'phm': m, pre, *dk = sid.split(':'); return f"Poly Haven model `{m}` ({(dk[0] if dk and dk[0] else pre + '*') or 'base'} maps)"
    return f"{'Poly Haven' if src == 'ph' else 'ambientCG'} `{sid}`"

def write_credits():
    L = ['# Credits - assets/mmo', '', 'Every asset in this folder is licensed **CC0 1.0 (public domain)** unless stated otherwise below.', '',
         '- Poly Haven - https://polyhaven.com/license (CC0). Authors per asset are listed on each asset page.',
         '- ambientCG - https://docs.ambientcg.com/license/ (CC0). Created by Lennart Demes.', '',
         '## Textures', '']
    for name, src, sid, res, flags, use in TEXTURES:
        if src in ('ph', 'phm'):
            pid = sid.split(':')[0]
            try: au = ', '.join(ph_info(pid).get('authors', {}).keys())
            except Exception: au = '?'
            what = 'maps of model ' if src == 'phm' else ''
            L.append(f'- `{name}` <- Poly Haven {what}"{pid}" by {au} - https://polyhaven.com/a/{pid} - CC0')
        else: L.append(f'- `{name}` <- ambientCG "{sid}" - https://ambientcg.com/a/{sid} - CC0')
    L += ['', '## Models (Poly Haven, CC0)', '']
    for i, use in MODELS:
        try: au = ', '.join(ph_info(i).get('authors', {}).keys())
        except Exception: au = '?'
        L.append(f'- `models/{i}` <- "{i}" by {au} - https://polyhaven.com/a/{i} - CC0')
    L += ['', '## HDRIs (Poly Haven, CC0)', '']
    for n, i, use in HDRIS:
        try: au = ', '.join(ph_info(i).get('authors', {}).keys())
        except Exception: au = '?'
        L.append(f'- `hdri/{n}.hdr` <- "{i}" by {au} - https://polyhaven.com/a/{i} - CC0')
    extra = os.path.join(OUT, 'CREDITS_extra.md')
    if os.path.exists(extra): L += ['', open(extra, encoding='utf-8').read().rstrip()]
    open(os.path.join(OUT, 'CREDITS.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')

# ------------------------------------------------------------------ alpha atlas regions (<name>_regions.json)
# Card atlases are irregular (Poly Haven ones are raw UV layouts), so for every alpha set we list the UV rectangle of each
# opaque island (a fir spray, a leaf, a grass blade...). Islands closer than ~1 % of the atlas are merged into one card.
def label8(mask):
    """Connected components (8-neighbourhood) of a bool array, vectorised: labels propagate as a running max until stable."""
    import numpy as np
    H, W = mask.shape
    lab = np.where(mask, np.arange(1, H * W + 1, dtype=np.int32).reshape(H, W), 0)
    while True:
        p = np.pad(lab, 1); m = lab.copy()
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                if dy != 1 or dx != 1: np.maximum(m, p[dy:dy + H, dx:dx + W], out=m)
        m[~mask] = 0
        if np.array_equal(m, lab): break
        lab = m
    u, inv = np.unique(lab, return_inverse=True)   # renumber 1..n (0 stays background)
    inv = inv.reshape(H, W).astype(np.int32)
    if u[0] != 0: inv += 1
    return inv, len(u) - (1 if u[0] == 0 else 0)

def clean_alpha(a_im, grid=512, area_min=0.08):
    """Poly Haven model alpha maps are white outside the foliage islands (pine cones, bark, filler UV space).
    Drop every island that covers > 8 % of the atlas by itself (no single needle spray / leaf is that big)."""
    import numpy as np
    from PIL import Image
    W, H = a_im.size
    a = np.asarray(a_im.resize((grid, grid), Image.BOX), dtype=np.float32) / 255.0
    lab, n = label8(a > 0.3)
    kill = np.zeros(n + 1, bool)
    for k in range(1, n + 1):
        if (lab == k).sum() / grid / grid > area_min: kill[k] = True
    junk = Image.fromarray((kill[lab] * 255).astype('uint8')).resize((W, H), Image.NEAREST)
    junk = np.asarray(junk) > 0
    junk = junk | np.roll(junk, 2, 0) | np.roll(junk, -2, 0) | np.roll(junk, 2, 1) | np.roll(junk, -2, 1)   # eat the soft edge too
    out = np.asarray(a_im, dtype=np.uint8).copy(); out[junk] = 0
    print('  clean_alpha: removed %d solid islands (%.0f %% of the atlas)' % (kill.sum(), junk.mean() * 100))
    return Image.fromarray(out, 'L')

def atlas_regions(name, grid=256, merge=3, min_area=0.002):
    import numpy as np
    from PIL import Image
    a_im = Image.open(os.path.join(TEX, f'{name}_alpha.jpg')).convert('L'); W, H = a_im.size
    a = np.asarray(a_im.resize((grid, grid), Image.BOX), dtype=np.float32) / 255.0
    m = a > 0.3
    g = m.copy()
    for _ in range(merge):   # binary dilation (8-neighbourhood) so the needles of one spray join up
        g = g | np.roll(g, 1, 0) | np.roll(g, -1, 0) | np.roll(g, 1, 1) | np.roll(g, -1, 1)
    lab, n = label8(g)
    out = []
    for k in range(1, n + 1):
        ys, xs = np.nonzero((lab == k) & m)
        if len(ys) == 0: continue
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        box = (x1 - x0) * (y1 - y0) / grid / grid
        if box < min_area: continue
        fill = float(a[y0:y1, x0:x1].mean())
        kind = 'solid strip (bark / stem, not a card)' if fill > 0.6 and box > 0.02 else 'card'
        px = [int(x0 * W / grid), int(y0 * H / grid), int(x1 * W / grid), int(y1 * H / grid)]
        out.append({'px': px, 'uv': [round(px[0] / W, 4), round(1 - px[3] / H, 4), round(px[2] / W, 4), round(1 - px[1] / H, 4)],
                    'aspect': round((px[2] - px[0]) / max(1, px[3] - px[1]), 3), 'fill': round(fill, 3), 'area': round(box, 4), 'kind': kind})
    out.sort(key=lambda r: -r['area'])
    return {'atlas': f'mmo/textures/{name}_diff.jpg', 'size': [W, H],
            'note': 'uv = [u0, v0, u1, v1] in three.js convention (flipY texture: v = 0 is the image bottom); px = [x0, y0, x1, y1] image pixels from the top-left. Sorted by area. Orientation of the spray inside its box is whatever the atlas has (look at _shots/mmo_hd/assets/foliage_regions.png).',
            'regions': out[:32]}

REGION_MERGE = {'fir_twig': 1, 'grass_clump': 1, 'grass_clump_dry': 1}   # how far (in 1/256 atlas) islands merge into one card

def do_regions():
    for t in TEXTURES:
        if 'a' not in t[4] or t[0].startswith('chainmail') or not os.path.exists(os.path.join(TEX, f'{t[0]}_alpha.jpg')): continue
        r = atlas_regions(t[0], merge=REGION_MERGE.get(t[0], 3))
        json.dump(r, open(os.path.join(TEX, f'{t[0]}_regions.json'), 'w', encoding='utf-8'), indent=1)
        print('regions', t[0].ljust(16), len(r['regions']))

# ------------------------------------------------------------------ contact sheets (look at them!)
def do_sheets():
    from PIL import Image, ImageDraw
    os.makedirs(SHOTS, exist_ok=True)
    groups = [('terrain', TEXTURES[:16]), ('building', TEXTURES[16:31]), ('character', TEXTURES[31:42]), ('nature', TEXTURES[42:])]
    S = 220
    for gname, ts in groups:
        rows = len(ts); sheet = Image.new('RGB', (S * 4 + 10, rows * (S + 4) + 4), (24, 24, 24)); d = ImageDraw.Draw(sheet)
        for r, t in enumerate(ts):
            name = t[0]; y = 4 + r * (S + 4)
            for c, suf in enumerate(('diff', 'nor', 'arm', 'alpha' if 'a' in t[4] else 'disp')):
                p = os.path.join(TEX, f'{name}_{suf}.jpg')
                if not os.path.exists(p): continue
                im = Image.open(p).convert('RGB')
                if c == 0:   # 2x2 tiling of the colour map shows seams / repetition
                    t2 = Image.new('RGB', (im.width * 2, im.height * 2))
                    for k in range(4): t2.paste(im, ((k % 2) * im.width, (k // 2) * im.height))
                    im = t2
                sheet.paste(im.resize((S, S), Image.LANCZOS), (4 + c * (S + 2), y))
            d.rectangle((6, y + 2, 6 + 7 * len(name) + 70, y + 16), fill=(0, 0, 0))
            d.text((8, y + 3), f'{name}  {tex_repeat(t)}', fill=(255, 240, 160))
        out = os.path.join(SHOTS, f'tex_{gname}.png'); sheet.save(out); print('sheet', out)
    # alpha atlases composited on grey, with the card regions from <name>_regions.json drawn on top
    al = [t for t in TEXTURES if 'a' in t[4] and os.path.exists(os.path.join(TEX, f'{t[0]}_alpha.jpg'))]
    S = 480; cols = 3; rows = (len(al) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * (S + 4) + 4, rows * (S + 4) + 4), (20, 20, 20)); d = ImageDraw.Draw(sheet)
    for k, t in enumerate(al):
        col = Image.open(os.path.join(TEX, f'{t[0]}_diff.jpg')).convert('RGB').resize((S, S), Image.LANCZOS)
        a = Image.open(os.path.join(TEX, f'{t[0]}_alpha.jpg')).convert('L').resize((S, S), Image.LANCZOS)
        im = Image.composite(col, Image.new('RGB', (S, S), (70, 78, 90)), a); di = ImageDraw.Draw(im)
        rp = os.path.join(TEX, f'{t[0]}_regions.json')
        if os.path.exists(rp):
            R = json.load(open(rp, encoding='utf-8')); W, H = R['size']
            for j, r in enumerate(R['regions']):
                x0, y0, x1, y1 = r['px']; di.rectangle((x0 * S / W, y0 * S / H, x1 * S / W, y1 * S / H), outline=(255, 200, 40))
                di.text((x0 * S / W + 2, y0 * S / H + 1), str(j), fill=(255, 230, 120))
        x, y = 4 + (k % cols) * (S + 4), 4 + (k // cols) * (S + 4); sheet.paste(im, (x, y))
        d.rectangle((x + 2, y + S - 16, x + 8 * len(t[0]) + 60, y + S - 2), fill=(0, 0, 0)); d.text((x + 4, y + S - 15), t[0], fill=(255, 240, 160))
    out = os.path.join(SHOTS, 'foliage_regions.png'); sheet.save(out); print('sheet', out)

if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if what in ('all', 'textures', 'regions'):
        if what != 'regions': do_textures()
        do_regions(); write_manifest()
    if what in ('all', 'models'): do_models(); write_manifest()
    if what in ('all', 'hdris'): do_hdris(); write_manifest()
    if what == 'manifest': write_manifest()
    if what in ('all', 'sheets'): do_sheets()
