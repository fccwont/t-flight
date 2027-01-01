# portable.py <file.zip> [--map=all|none|marmara,ege,...]: the native game for Windows as a zip that is only unpacked and started, without a setup.
# Needs native/build/T-Flight.exe and T-Flight-OpenGL.exe (tools/native/build/win.sh). The list of files is the one of the Debian packages.
# --map: the regions of scenery/earth/packs.json that go in (all of them when nothing is said). GitHub takes files up to 2 GB: the game with
# one region stays below. "Harita ekle.cmd" in the zip adds the region zips of the browser game (T-Flight-Earth-*.zip) later.
import concurrent.futures as cf, json, os, runpy, subprocess, sys, time, zipfile, zlib
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
to = sys.argv[1]; want = next((a[6:] for a in sys.argv if a.startswith('--map=')), 'all'); os.makedirs(os.path.dirname(to) or '.', exist_ok=True)
os.environ['ONLY'] = 'nothing'; sys.argv = ['deb.py', 'native/build/T-Flight', os.path.dirname(to) or '.']
d = runpy.run_path('tools/native/linux/deb.py')
own = lambda l: [p for p, _ in l if not p.startswith(('tools/', 'native/build/', 'native/data/fonts/'))]
shaders = ['native/data/shaders/' + n for n in os.listdir('native/data/shaders') if os.path.isfile('native/data/shaders/' + n)]
source = [p for p in subprocess.run(['git', 'ls-files', 'native/src', 'native/README.md'], stdout=subprocess.PIPE, check=True, text=True).stdout.split('\n') if p]
packs = json.load(open('scenery/earth/packs.json', encoding='utf-8'))['packs']; ids = [p['id'] for p in packs]
if want not in ('all', 'none') and set(want.split(',')) - set(ids): sys.exit('regions: ' + ' '.join(ids))
packs = [p for p in packs if want == 'all' or p['id'] in want.split(',')]; tiles = {t for p in packs for t in p['tiles']}
files = [('native/build/T-Flight.exe', 'T-Flight.exe'), ('native/build/T-Flight-OpenGL.exe', 'T-Flight-OpenGL.exe')]
files += [(p, p) for p in own(d['base']) + shaders + source + own(d['aircraft']) + own(d['map_'](lambda t, e: True)) if not p.startswith('scenery/earth/') or not d['tile'].match(p.split('/')[2]) or p.split('/')[2] in tiles]
MORE = '''Öbür bölgeler için T-Flight-Earth-Ege.zip gibi bölge zip'lerini bu klasöre kopyala,
   sonra "Harita ekle.cmd" dosyasına çift tıkla.'''
READ = '''T-Flight (Windows 10/11, 64 bit)

1. Zip dosyasına sağ tıkla, "Tümünü ayıkla" de. Oyunu zip'in içinden açma.
2. Ayıklanan klasörde T-Flight.exe dosyasına çift tıkla. Kurulum yok, yönetici şifresi istemez.
3. Windows "Kişisel bilgisayarınız korundu" derse: Ek bilgi, sonra Yine de çalıştır.
4. Oyun açılmazsa T-Flight-OpenGL.exe dosyasını dene. O da açılmazsa bilgisayarın ekran kartı
   bu oyun için eski demektir (OpenGL 4.6 gerekir). Sebebi native/data/cache/log.txt dosyasında yazar.
5. Bu zip'teki harita: ''' + ('Türkiye ve Yunanistan.' if want == 'all' else (', '.join(p['name'] for p in packs) or 'yok') + '. Olmayan bölgeler deniz görünür.\n   ' + MORE) + '''

Oyunun R++ kodu: native/src klasöründe.
Kullanılan modellerin sahipleri ve lisansları: CREDITS.md ve docs/MODEL_SOURCES.md.
'''
ADD = '''@echo off
chcp 65001 >nul
title T-Flight
cd /d "%~dp0"
set n=0
for %%z in ("T-Flight-Earth-*.zip" "%USERPROFILE%\\Downloads\\T-Flight-Earth-*.zip") do call :one "%%~fz"
if %n%==0 echo Bölge zip'i bulunamadı. T-Flight-Earth-Ege.zip gibi dosyaları bu klasöre kopyala, yeniden dene.
if not %n%==0 echo Bitti, oyunu açabilirsin.
pause
exit /b
:one
echo %~n1 ekleniyor...
"%SystemRoot%\\System32\\tar.exe" -xf %1 -C scenery\\earth && set /a n+=1 || echo %~n1 açılamadı.
exit /b
'''

PACKED = ('.gz', '.jpg', '.jpeg', '.png', '.webp', '.ogg', '.mp3'); PIECE = 1 << 23
def squeeze(data, before, last):
    z = zlib.compressobj(6, zlib.DEFLATED, -15, 9, 0, before) if before else zlib.compressobj(6, zlib.DEFLATED, -15, 9)
    return z.compress(data) + z.flush(zlib.Z_FINISH if last else zlib.Z_SYNC_FLUSH)
def pack(out, files):
    t0 = time.time(); seen = set(); whole = 0
    with zipfile.ZipFile(out + '.part', 'w', zipfile.ZIP_DEFLATED) as z, cf.ThreadPoolExecutor(10) as pool:
        waiting = []; held = 0
        def write():
            nonlocal held
            info, crc, size, jobs = waiting.pop(0); parts = [j.result() if isinstance(j, cf.Future) else j for j in jobs]; held -= size
            info.CRC, info.file_size, info.compress_size = crc, size, sum(map(len, parts)); info.header_offset = z.fp.tell()
            z.fp.write(info.FileHeader()); [z.fp.write(p) for p in parts]
            z.filelist.append(info); z.NameToInfo[info.filename] = info; z.start_dir = z.fp.tell(); z._didModify = True
        def add(src, dst, size, pieces):
            nonlocal held, whole
            info = zipfile.ZipInfo('T-Flight/' + dst, time.localtime(os.path.getmtime(src))[:6] if src else time.localtime()[:6]); info.external_attr = 0o644 << 16
            stored = dst.lower().endswith(PACKED); info.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
            crc = 0; jobs = []; before = b''; got = 0
            for data in pieces:
                cf.wait([j for j in jobs[:-24] if isinstance(j, cf.Future)])                 # not more than 200 MB in work
                crc = zlib.crc32(data, crc); got += len(data)
                jobs.append(data if stored else pool.submit(squeeze, data, before, got >= size)); before = data[-32768:]
            if got != size: sys.exit('changed while it was read: ' + src)
            waiting.append((info, crc, size, jobs)); held += size; whole += size
            while waiting and (held > 700 << 20 or len(waiting) > 4000): write()
        for name, text in ('OKU.txt', READ.encode('utf-8-sig')), ('Harita ekle.cmd', ADD.encode()): text = text.replace(b'\n', b'\r\n'); add(None, name, len(text), [text])
        for src, dst in files:
            if dst in seen: continue
            seen.add(dst); size = os.path.getsize(src)
            with open(src, 'rb') as g: add(src, dst, size, iter(lambda: g.read(PIECE), b'') if size else [b''])
        while waiting: write()
    os.replace(out + '.part', out)
    print('%s: %d files, %.0f MB -> %.0f MB, %.0f s' % (out, len(seen), whole / 1e6, os.path.getsize(out) / 1e6, time.time() - t0), flush=True)
if not os.environ.get('LISTONLY'): pack(to, files)                            # (setup/pack.py only takes the list)
