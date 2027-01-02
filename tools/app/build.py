# Builds the Windows app for the flight sim:
#   dist/T-Flight/                 portable folder: T-Flight.exe (launcher) + app/ (game files) + OKU-BENI.txt
#   dist/T-Flight-Portable.zip     the same folder zipped (USB / no-install use)
#   dist/T-Flight-Setup.exe        per-user installer (desktop + start-menu shortcut), payload = the portable folder
# usage: python tools/app/build.py      (needs the .NET 10 SDK; Pillow for the icon)
import os, shutil, subprocess, zipfile, fnmatch
import zipw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
HERE = os.path.join(ROOT, 'tools', 'app')
DIST = os.path.join(ROOT, os.environ.get('DIST', 'dist'))  # DIST=dist_new builds beside the last package
STAGE = os.path.join(DIST, 'T-Flight')

# game files (relative to ROOT); the 146 MB source Learjet and the unused C172 glbs stay out, also the models that only a test
# address opens (155 MB): b737pit.glb (?pit=hakai), b737.glb (?b737model=max), c172_interior.glb (?cockpit=model)
INCLUDE = ['index.html', 'discord.json', 'flight.html', 'flight-classic.html', 'f22.html', 'editor.html', 'game.js',
           'engine', 'flight', 'sim', 'editor', 'downhill', 'vendor', 'assets/hdri', 'assets/textures', 'assets/ui', 'assets/sounds', 'assets/trees',
           'assets/models/learjet35a_opt.glb', 'assets/models/tug_towbarless.glb', 'assets/models/f22.glb', 'assets/models/f22x_pit.glb', 'assets/models/f22x_tex.bin', 'assets/models/f22x_pilot.glb', 'assets/models/carrier_cvn78.glb', 'assets/models/b2.glb', 'assets/models/a400m.glb', 'assets/models/f117.glb', 'assets/models/b737fg.glb', 'assets/liveries', 'assets/models/static', 'assets/models/sr71.glb', 'assets/models/c17.glb', 'assets/models/b737_pit.glb', 'assets/models/b779_pit.glb', 'assets/models/b744_pit.glb', 'assets/models/an225.glb', 'assets/models/concorde.glb', 'assets/models/concorde_pit.glb', 'assets/models/an225_pit.glb', 'assets/models/c172_pit.glb', 'assets/models/pa18.glb', 'assets/models/pa18_pit.glb', 'assets/models/g115.glb', 'assets/models/g115_pit.glb', 'assets/models/sr22.glb', 'assets/models/sr22_pit.glb', 'assets/models/c402.glb', 'assets/models/c402_pit.glb', 'assets/models/b58.glb', 'assets/models/b58_pit.glb', 'assets/models/b350.glb', 'assets/models/b350_pit.glb', 'assets/models/sf50.glb', 'assets/models/sf50_pit.glb', 'assets/models/g120tp.glb', 'assets/models/g120tp_pit.glb', 'assets/models/c17_pit.glb', 'assets/models/c17x_pit.bin', 'assets/models/c17x_tex.bin', 'assets/models/sr71_pit.glb', 'assets/models/concorde_panels.json', 'assets/models/concorde_panels.webp', 'assets/models/b779.glb', 'assets/models/b77f.glb', 'assets/models/b744.glb', 'assets/models/a320.glb', 'assets/models/a320_pit.glb', 'assets/models/a380.glb', 'assets/models/a380_pit.glb', 'assets/models/cap10.glb', 'assets/models/cap10_pit.glb', 'assets/models/ea300.glb', 'assets/models/ea300_pit.glb', 'assets/models/a380x_pit.bin', 'assets/models/a380x_tex.bin', 'assets/models/an225fg.glb', 'assets/models/an225_deck.glb', 'assets/models/f22_pit.glb', 'assets/models/f16_parts.glb', 'assets/mmo/models/wooden_crate_01', 'assets/models/*LICENSE*',
           'scenery/earth/packs.json', 'scenery/earth/overview.json', 'scenery/earth/overview.bin.gz', 'scenery/earth/airports', 'scenery/earth/landmarks', 'scenery/earth/far.jpg']  # earth world: pack manifest + airport layouts + landmark models; the tiles come as scenery packs (tools/earth/pack_regions.mjs)
# fighters of the military page on the common base (sim/f22/roster.js): outside model + office, real paint schemes in assets/skins
FIGHTERS = ['f15', 'f16', 'f14', 'f18', 'a10', 'su35', 'mig29']
INCLUDE += ['assets/skins'] + [p for i in FIGHTERS for p in (f'assets/models/{i}.glb', f'assets/models/{i}_pit.glb') if os.path.exists(os.path.join(ROOT, p))]
INCLUDE += [f'assets/mmo/textures/{t}_{m}.jpg' for t in ('leather_black', 'steel_dark', 'wool') for m in ('diff', 'nor', 'arm')]  # seats, metal and carpet of the Learjet (sim/aircraft/jet/lj35Interior.js)
OFFICES = [p for p in ('assets/models/f117_pit.glb', 'assets/models/sr71_office.glb', 'assets/models/b2_pit.glb', 'assets/models/b2_levers.glb', 'assets/models/brakechute.glb') if os.path.exists(os.path.join(ROOT, p))]  # cockpits of the F-117, SR-71 and B-2 (sim/f22/*office.js)
INCLUDE += OFFICES
INCLUDE += [p for p in ('assets/models/lj35_cabin.bin',) if os.path.exists(os.path.join(ROOT, p))]  # baked daylight of the Learjet's cabin
EXCLUDE = ['sim/aircraft/jet/build', '*.py', '__pycache__']

README = """T-Flight
==================

Kurulum (önerilen):  T-Flight-Setup.exe'yi çalıştır. Yönetici izni gerekmez; masaüstüne 'T-Flight' kısayolu ekler.
Kurulumsuz (USB):    Bu klasörde T-Flight.exe'ye çift tıkla.

Oyun Edge (yoksa Chrome) içinde kendi penceresinde açılır. Kapatınca her şey kapanır.
Windows "bilinmeyen yayıncı" uyarısı verirse: "Ek bilgi" > "Yine de çalıştır".
Oyun yavaşsa menüden grafik kalitesini "Low" yap.

Krediler: Learjet 35A modeli - mudkipz321 (Sketchfab, CC-BY-4.0); Cessna 172 iç mekan - KOG_THORNS (Sketchfab, CC-BY);
Pushback tug "Towing Tractor" - Swissport Academy (Sketchfab, CC-BY-4.0);
F-22 "F22 Raptor FREE" - NLM-Group (Sketchfab, CC-BY-4.0); F-22 cockpit and pilot - modified from the Grinnelli Designs F-22A Raptor by Joseph Grinnelli (GPL-3.0-or-later, github.com/grinnellidesigns/f-22a);
F-15C Eagle - modified from the FlightGear F-15 by Richard Harrison, Enrique Laso, Nikolai V. Chr., Joshua Davidson and contributors (GPL-2.0-or-later, sourceforge.net/p/flightgear/fgaddon), ejection seat from the Grinnelli Designs F-22A (GPL-3.0-or-later), stick grip from the FlightGear F-16 by Nikolai V. Chr. (GPL-2.0, github.com/NikolaiVChr/f16);
F-14B Tomcat - modified from the FlightGear F-14 by Alexis Bory, Enrique Laso, Anders Gidenstam, Richard Harrison and contributors (GPL-2.0-or-later, github.com/Zaretto/f-14b);
F/A-18C Hornet (Blue Angels) - modified from the FlightGear F/A-18C by StuartC, Mathias Froehlich and the FGUK team, Blue Angels paint by Gary Brown (GPL-2.0, github.com/FGMEMBERS/F-18C), pilot figure from the FlightGear F-14 (GPL-2.0-or-later); cockpit: parts of OpenHornet (OpenHornet © 2015-2023, www.OpenHornet.com) and panel lettering from hornet-vr-trainer (github.com/bpdbdc/hornet-vr-trainer), both CC BY-NC-SA 4.0, changed for T-Flight, not endorsed by their authors;
Su-35S - modified from the FlightGear Su-27SK by Yanes Bechir, the FGUK team, Sidi Liang and contributors (GPL-2.0, github.com/yanes19/SU-27SK), front panel and displays made for T-Flight after photographs;
MiG-29 (9-12) - modified from the FlightGear MiG-29 9-12 by Sergey Salov, Enrique Laso Leon, Oleg Ard, the FGUK team and contributors (GPL-3.0-or-later, github.com/ShFsn/MiG-29_9-12);
"Gerald R Ford aircraft Carrier" - waelXcm (Sketchfab, CC-BY-4.0);
"Northrop Grumman B-2 Spirit - FREE" - bohmerang (Sketchfab, CC-BY-NC-SA-4.0);
"Concorde 3D Model" - thomas333 (Sketchfab, CC-BY-4.0);
"F-117A Nighthawk - Game-Ready Jet" - xFORTUNAx (Sketchfab, CC-BY-4.0); "Lockheed SR-71 Blackbird" - helijah (Sketchfab);
"c17 Globemaster with animation" - pilotcandle5470 (Sketchfab, CC-BY-4.0); "Airbus A400M Atlas - ZM403" - mgg8 (Sketchfab, CC0);
F-117A cockpit - made for T-Flight after the drawings of the flight manual and photographs; ejection seat, throttle and stick grip modified from the Grinnelli Designs F-22A (GPL-3.0-or-later);
F-117A drag chute (app/assets/models/brakechute.glb) - from the FlightGear Lockheed-SR71 by Emmanuel Baranger (GPL-2.0-or-later);
SR-71A cockpit - made for T-Flight after the declassified flight manual SR-71A-1; shell from the FlightGear Lockheed-SR71 by Emmanuel Baranger (GPL-2.0-or-later);
B-2A flight deck - made for T-Flight after published photographs; seats from the Grinnelli Designs F-22A (GPL-3.0-or-later), consoles, pedals and stick grips from the FlightGear F-15 and F-16 (GPL-2.0-or-later),
throttles from the C-17 by Delta Simulations (CC BY-NC 4.0, app/assets/models/b2_levers.glb);
Cessna 402C - modified from the FlightGear Cessna 421 Golden Eagle by Emmanuel Baranger / helijah (GPL-2.0-or-later, sourceforge.net/p/flightgear/fgaddon), cockpit and cabin from the FlightGear Cessna 310 by magnetic-eagle, ysopflying, chad3006 and contributors (GPL-3.0);
Piper PA-18 Super Cub - modified from the FlightGear J3Cub / PA-18 by David Megginson, Jim Wilson, Don Lavelle, Erik Hofman, Anders Gidenstam, Gilberto Agostinho, Wayne Bragg and the c172p team (GPL-3.0), paint schemes by Brett Harrison (GPL-2.0-or-later);
Cirrus SR22 - modified from the FlightGear Cirrus SR22 by Emmanuel Baranger (GPL-2.0-or-later), cockpit from the FlightGear Cirrus SR22T by Benedikt Wolf (D-ECHO) and contributors (GPL-2.0);
Beechcraft King Air 350 - modified from the FlightGear Beechcraft King Air by Emmanuel Baranger, paints by Gary Brown (GPL-2.0);
flight deck and cabin from the FlightGear KingAir-350 by C-FWES, SM, D-ECHO, Lesbof, Bomber, it0uchpods, GabrielYV, IAHM-COL, JWocky (GPL-3.0, github.com/C-FWES/KingAir-350);
Beechcraft Baron 58 - modified from the FlightGear B58-Baron by Adrian Fernandez Gomez (GPL-2.0);
Cirrus Vision SF50 - own exterior and cabin lining; dash, pedestal, controls and seats from the FlightGear Cirrus SR22T by Benedikt Wolf (D-ECHO) and contributors, side yokes by Emmanuel Baranger (GPL-2.0);
CAP 10C - modified from the FlightGear Cap10C by Flavien Blanc, Clement de l'Hamaide, Christian Thiriot (PATTEN) and the PAF team (GPL-2.0-or-later);
Extra 300L - modified from EXTRA-EA300 for FlightGear by Patrizio Melis (GPL-2.0, github.com/cobe571/EXTRA-EA300);
Grob G 115E Tutor - modified from the FlightGear Grob-G115 by Emmanuel Baranger and Jon Stockill (GPL-2.0-or-later);
Grob G 120TP - own model (exterior and cockpit);
Airbus A380 and A400M flight decks: A380X cockpit by FlyByWire Simulations (flybywiresim.com), CC BY-NC 4.0, github.com/flybywiresim/aircraft-large-files;
simplified and repacked for this simulator, not endorsed by FlyByWire;
C-17A flight deck: interior of the C-17 for MSFS by Delta Simulations, CC BY-NC 4.0, github.com/Delta-Simulations/MSFS-C-17;
simplified and repacked for this simulator, not endorsed by Delta Simulations;
Boeing 777-9 - Franck VMD, FlightGear Boeing 777 (GPL-2.0, github.com/franck-vmd/Boeing-777-Flightgear);
Airbus A320-200 + flight deck - FlightGear A320-family authors (Josh Davidson / Octal450 et al.) (GPL-2.0, github.com/legoboyvdlp/A320-family);
Cessna 172 cockpit and airframe - modified from the FlightGear c172p by the c172p team (GPL-2.0-or-later, github.com/c172p-team/c172p);
Boeing 737-800 - modified from the FlightGear 737-800YV by YV3399 and the 737 authors (GPL-2.0, github.com/YV3399/737-800YV); "Boeing 737 MAX 8" - Dlourine (Sketchfab, CC-BY-4.0);
Boeing 747-400 - modified from the FlightGear 747-400 by Gijs de Rooy and contributors (GPL-2.0, github.com/Gijsrooy/747-400); Boeing 777-200F - Franck VMD (GPL-2.0, see 777-9);
Airbus A380-800 exterior - modified from the FlightGear A380-omega by Narendran Muraleedharan and contributors (GPL-2.0, github.com/LincolnWorks-FlightGear/A380-omega);
"Antonov An-225 Mriya" - Giallovero (Sketchfab, CC-BY-4.0); An-225 cockpit - modified from the FlightGear AN-225-Mrija by Herbert Wagner (HerbyW), firefly and Lee Elliott (GPL-2.0-or-later, github.com/HerbyW/AN-225-Mrija);
Concorde cockpit - modified from the FlightGear Concorde by Christian Le Moigne, BAWV12 and contributors (GPL-2.0-or-later, github.com/BAWV12/Concorde);
dokular / HDRI - Poly Haven (CC0); Three.js (MIT). Ayrıntılar: app/assets/models/*LICENSE*.txt
Havayolu boyaları: FlightGear livery yazarları (GPL-2.0, app/assets/liveries/CREDITS.txt).
Kokpit sesleri: FlightGear A320-family / fgdata ve NikolaiVChr/f16 (GPL, app/assets/sounds/voice/CREDITS.txt). Ağaçlar: Poly Haven (CC0).

TÜRKİYE (gerçek dünya): menüde "Dünya: Türkiye". T-Flight-Setup.exe bütün Türkiye'yi kurar.
Taşınabilir sürümde (zip) yalnız Marmara vardır; diğer bölgeler
(Ege, Akdeniz, İç Anadolu, Karadeniz, Doğu Anadolu, Güneydoğu Anadolu) ayrı indirilir: T-Flight-Earth-<Bölge>.zip
dosyasını app/scenery/earth/ klasörüne çıkar, oyunu yeniden aç.
Harita verisi: © OpenStreetMap katkıcıları (ODbL 1.0); Copernicus DEM (© DLR / Airbus, Copernicus);
ESA WorldCover (CC-BY 4.0); Sentinel-2 cloudless 2017 - s2maps.eu, EOX IT Services GmbH (CC-BY 4.0, contains modified
Copernicus Sentinel data); havalimanları: OurAirports (kamu malı), X-Plane Scenery Gateway katkıcıları (GPL v2+).
ILS kimlik/frekansları uydurmadır; gerçek uçuşta kullanılmaz.

LİSANS: Oyun ücretsizdir. GPL lisanslı parçalar (FlightGear kokpit/uçak modelleri, X-Plane Gateway havalimanı
verileri, havayolu boyaları) içerdiği için oyunun kaynak kodu da aynı lisansla paylaşılır. Bazı modeller ticari
kullanıma izin vermez (CC-BY-NC); oyun satılamaz.
"""


def skip(rel):
    rel = rel.replace('\\', '/')
    return any(rel == e or rel.startswith(e + '/') or fnmatch.fnmatch(os.path.basename(rel), e) for e in EXCLUDE)


# PUBLIC=1 (env) or --public: release build without the military / f22 mode (still in development):
# no f22.html, no military models, and the military aircraft cards are stripped from the staged flight.html.
PUBLIC = os.environ.get('PUBLIC') == '1' or '--public' in __import__('sys').argv
MILITARY = ['f22.html', 'f22.bat', 'assets/models/f22.glb', 'assets/models/carrier_cvn78.glb', 'assets/models/b2.glb',
            'assets/models/a400m.glb', 'assets/models/f117.glb', 'assets/models/sr71.glb', 'assets/models/c17.glb',
            'assets/models/c17_pit.glb', 'assets/models/c17x_pit.bin', 'assets/models/c17x_tex.bin', 'assets/models/sr71_pit.glb', 'assets/models/f22_pit.glb', 'assets/models/f22x_pit.glb', 'assets/models/f22x_tex.bin', 'assets/models/f22x_pilot.glb', 'assets/models/f16_parts.glb']
MIL_IDS = ['f22', 'b2', 'f117', 'a400', 'sr71', 'c17'] + FIGHTERS
MILITARY += OFFICES + ['assets/skins'] + [f'assets/models/{i}{k}.glb' for i in FIGHTERS for k in ('', '_pit')]
MILITARY += [f'assets/ui/{d}' for i in MIL_IDS for d in (f'show/{i}.glb', f'fly/{i}.glb', f'cards/{i}.webp', f'cards/{i}.jpg', f'load/{i}.jpg', f'{i}.png')]


def strip_military(dst):
    import re
    p = os.path.join(dst, 'flight.html')
    if not os.path.exists(p): return
    h = open(p, encoding='utf-8').read()
    # military cards / buttons sit between <!--mil--> ... <!--/mil--> markers (aircraft list, home menu)
    h = re.sub(r'[ \t]*<!--mil-->.*?<!--/mil-->\n?', '', h, flags=re.S)
    h = re.sub(r'\s*<div class="acard" data-href="f22\.html[^"]*"[^>]*>\s*<div[^>]*></div>\s*<div>.*?</div>\s*</div>', '', h, flags=re.S)
    h = re.sub(r'\s*<button[^>]*data-(?:cmd|home)="f22"[^>]*>.*?</button>', '', h, flags=re.S)
    open(p, 'w', encoding='utf-8').write(h)


# HIDE_AC=b58,sr22 (env): aircraft that are not finished yet do not get a card in the staged flight.html
def hide_aircraft(dst):
    import re
    p = os.path.join(dst, 'flight.html')
    h = open(p, encoding='utf-8', newline='').read()
    for a in filter(None, os.environ.get('HIDE_AC', '').split(',')):
        h, n = re.subn(rf'[ \t]*<div class="acard" data-ac="{a}".*?</span></div>\r?\n', '', h)
        print('hidden aircraft', a, n)
    open(p, 'w', encoding='utf-8', newline='').write(h)


def copy_app(dst):
    for pat in INCLUDE:
        for src in ([os.path.join(ROOT, pat)] if '*' not in pat else
                    [os.path.join(ROOT, os.path.dirname(pat), f) for f in os.listdir(os.path.join(ROOT, os.path.dirname(pat)))
                     if fnmatch.fnmatch(f, os.path.basename(pat))]):
            rel = os.path.relpath(src, ROOT)
            if os.path.isdir(src):
                for d, _, files in os.walk(src):
                    for f in files:
                        r = os.path.relpath(os.path.join(d, f), ROOT)
                        if skip(r) or (PUBLIC and r.replace(os.sep, '/') in MILITARY): continue
                        os.makedirs(os.path.join(dst, os.path.dirname(r)), exist_ok=True)
                        shutil.copy2(os.path.join(d, f), os.path.join(dst, r))
            else:
                if PUBLIC and rel.replace(os.sep, '/') in MILITARY: continue
                os.makedirs(os.path.join(dst, os.path.dirname(rel)), exist_ok=True)
                shutil.copy2(src, os.path.join(dst, rel))
    overlay(dst)
    if PUBLIC: strip_military(dst)
    hide_aircraft(dst)
    copy_scenery(dst)


# SNAP=<folder> (env): last good copies of files somebody is working on at the moment; they go in instead of the project's.
# LEAVE=<regex>: new files that are not finished stay out
def overlay(dst):
    import re
    snap, leave, have = os.environ.get('SNAP'), os.environ.get('LEAVE'), set()
    for d, _, files in os.walk(snap) if snap else ():
        for f in files:
            r = os.path.relpath(os.path.join(d, f), snap)
            have.add(r.replace(os.sep, '/'))
            os.makedirs(os.path.join(dst, os.path.dirname(r)), exist_ok=True)
            shutil.copy2(os.path.join(d, f), os.path.join(dst, r))
    if leave:
        for d, _, files in os.walk(dst):
            for f in files:
                r = os.path.relpath(os.path.join(d, f), dst).replace(os.sep, '/')
                if re.search(leave, r) and r not in have: os.remove(os.path.join(d, f)); print('left out', r)
    if have: print(len(have), 'files from', snap)


# Earth-world scenery: the game ships only the region packs named in SCENERY_PACKS (default "marmara", comma list,
# "all" = every pack, "none") unpacked into app/scenery/earth/ (tile folders + packs/<id>.json); no dev index.json,
# so the runtime sees exactly those packs. The other regions are separate downloads (_release/earth/*.zip).
def copy_scenery(dst):
    import json
    src = os.path.join(ROOT, 'scenery', 'earth')
    mf = os.path.join(ROOT, '_release', 'earth', 'manifest.json')
    want = os.environ.get('SCENERY_PACKS', 'marmara')
    if want == 'none' or not os.path.exists(mf): return
    packs = json.load(open(mf, encoding='utf-8'))['packs']
    if want != 'all': packs = [p for p in packs if p['id'] in want.split(',')]
    out = os.path.join(dst, 'scenery', 'earth')
    os.makedirs(out, exist_ok=True)
    n = 0
    for pk in packs:  # the pack zip is exactly what a player unzips into scenery/earth/
        with zipfile.ZipFile(os.path.join(ROOT, '_release', 'earth', pk['file'])) as z: z.extractall(out)
        n += len(pk['tiles'])
    print('scenery packs', [p['id'] for p in packs], 'tiles', n)


def make_icon():
    ico = os.path.join(HERE, 'Launcher', 'app.ico')
    if os.path.exists(ico): return
    from PIL import Image
    im = Image.open(os.path.join(ROOT, 'assets', 'ui', 'lj35.png')).convert('RGBA')
    s = min(im.size)
    im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
    im.save(ico, sizes=[(256, 256), (64, 64), (48, 48), (32, 32), (16, 16)])


def publish(proj, out):
    subprocess.run(['dotnet', 'publish', os.path.join(HERE, proj), '-c', 'Release', '-o', out, '--nologo', '-v', 'q'], check=True)


# the portable zip and the game zip inside the setup hold the same files: compressed once for both
def zips(portable, payload):
    L = []
    for d, _, files in os.walk(STAGE):
        for f in files: p = os.path.join(d, f); L.append(('T-Flight/' + os.path.relpath(p, STAGE).replace(os.sep, '/'), p, 0o644))
    with open(portable, 'wb') as a, open(payload, 'wb') as b: zipw.write(a, L, twin=(b, 'T-Flight/'))


# T-Flight-Setup.exe = the installer program + the game zip + every scenery pack that is not in the game zip, appended as
# they are (nothing embedded: no 2 GB limit, little memory). End of the file: table (offset, length)*, its offset, count, magic.
def make_setup(payload):
    import glob, struct
    publish('Setup', os.path.join(HERE, 'out', 'setup'))
    inside = os.environ.get('SCENERY_PACKS', 'marmara').split(',')
    packs = []
    for d in (os.path.join(ROOT, '_release', 'earth'), os.path.join(DIST, 'earth')):
        mf = os.path.join(d, 'manifest.json')
        if not packs and os.path.exists(mf):
            import json
            packs = [os.path.join(d, p['file']) for p in json.load(open(mf, encoding='utf-8'))['packs'] if p['id'] not in inside and 'all' not in inside]
    out = os.path.join(DIST, 'T-Flight-Setup.exe')
    shutil.copy2(os.path.join(HERE, 'out', 'setup', 'T-Flight-Setup.exe'), out)
    table = []
    with open(out, 'ab') as f:
        for p in [payload] + packs:
            table.append((f.tell(), os.path.getsize(p)))
            with open(p, 'rb') as s: shutil.copyfileobj(s, f, 1 << 22)
        at = f.tell()
        for o, n in table: f.write(struct.pack('<qq', o, n))
        f.write(struct.pack('<qq8s', at, len(table), b'TENGPAK1'))
        size = f.tell()
    assert size < 4 * 2**30 - 2**20, 'Windows does not start programs of 4 GB or more'
    os.remove(payload)
    print(f'setup: game + {len(packs)} scenery packs, {size / 2**30:.2f} GB')


if __name__ == '__main__':
    shutil.rmtree(DIST, ignore_errors=True)
    os.makedirs(STAGE)
    make_icon()
    print('launcher...')
    publish('Launcher', os.path.join(HERE, 'out', 'launcher'))
    shutil.copy2(os.path.join(HERE, 'out', 'launcher', 'T-Flight.exe'), STAGE)
    print('game files...')
    copy_app(os.path.join(STAGE, 'app'))
    with open(os.path.join(STAGE, 'OKU-BENI.txt'), 'w', encoding='utf-8-sig') as f: f.write(README)
    print('zips...')
    payload = os.path.join(HERE, 'out', 'payload.zip')
    zips(os.path.join(DIST, 'T-Flight-Portable.zip'), payload)
    print('setup...')
    make_setup(payload)
    for f in sorted(os.listdir(DIST)):
        p = os.path.join(DIST, f)
        if os.path.isfile(p): print(f'{f}: {os.path.getsize(p) / 2**20:.1f} MB')
