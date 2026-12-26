# Mac edition of T-Flight: one zip with the folder T-Flight = T-Flight.command (double-click), app/ (the game) and OKU-BENI.txt.
#   python tools/app/build_mac.py [output folder]      from the staged game dist/T-Flight (tools/app/build.py)
#   -> _release/mac/T-Flight-Mac.zip (without regions; the region zips are the same as for Windows)
# The start script uses sh, perl and unzip of macOS and Chrome / Edge / Brave: no program of ours has to be built or signed.
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import zipw
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..')); STAGE = os.path.join(ROOT, 'dist', 'T-Flight')
OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, '_release', 'mac'); TILE = re.compile(r'^app/scenery/earth/([NS]\d\d[EW]\d\d\d|packs)/')
README = '''T-Flight (Mac)
==============

Gerekenler: macOS ve Google Chrome (Edge ya da Brave de olur). Oyun bir Mac'te henüz denenmedi; sorun çıkarsa haber ver.

Açmak: "T-Flight.command" dosyasına çift tıkla. Küçük bir Terminal penceresi ve oyun penceresi açılır; oynarken ikisi de
açık kalsın. Oyun penceresini kapatınca Terminal kendisi durur.

İlk açılışta Mac "açılamadı" der, çünkü oyun Apple'a kayıtlı değil. Bir kere şunu yap:
  1. Uyarıda "Bitti" de.
  2. Elma menüsü > Sistem Ayarları > Gizlilik ve Güvenlik. En altta T-Flight.command için "Yine de Aç" düğmesine bas.
Terminal "İndirilenler klasörüne erişmek istiyor" diye sorarsa "İzin Ver" de.

TÜRKİYE HARİTASI: bölgeler ayrı ziplerdir (T-Flight-Earth-<Bölge>.zip). İstediklerini indir, T-Flight.command dosyasının yanına
koy ya da İndirilenler klasöründe bırak ve oyunu yeniden aç; hepsini kendisi yerleştirir. Zipleri açman gerekmez.

Oyun yavaşsa menüden grafik kalitesini "Low" yap. Discord'da "oynuyor" yazısı Mac'te yok.

'''


def text(p):
    with open(p, 'rb') as f: return f.read()


def entries():
    yield 'T-Flight/T-Flight.command', text(os.path.join(HERE, 'mac', 'T-Flight.command')).replace(b'\r', b''), 0o755
    t = text(os.path.join(STAGE, 'OKU-BENI.txt')).decode('utf-8-sig'); yield 'T-Flight/OKU-BENI.txt', (README + t[t.index('Krediler:'):t.index('TÜRKİYE (gerçek dünya)')] + t[t.index('Harita verisi:'):]).encode('utf-8'), 0o644
    for n in ('server.pl', 'alive.js'): yield 'T-Flight/app/mac/' + n, text(os.path.join(HERE, 'mac', n)).replace(b'\r', b''), 0o644
    for d, _, fs in sorted(os.walk(os.path.join(STAGE, 'app'))):
        for f in sorted(fs):
            p = os.path.join(d, f); rel = os.path.relpath(p, STAGE).replace('\\', '/')
            if TILE.match(rel): continue
            if rel in ('app/flight.html', 'app/f22.html'): # the pages tell the start script that their window is open
                b = text(p); i = b.lower().index(b'<head>') + 6; yield 'T-Flight/' + rel, b[:i] + b'<script src="mac/alive.js"></script>' + b[i:], 0o644
            else: yield 'T-Flight/' + rel, p, 0o644


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); z = os.path.join(OUT, 'T-Flight-Mac.zip')
    with open(z + '.tmp', 'wb') as f: size, raw = zipw.write(f, entries())
    os.replace(z + '.tmp', z); print(f'{raw / 1e6:.0f} MB -> {z} {size / 1e6:.0f} MB', 'OK for itch.io' if size < 10**9 else 'TOO BIG for itch.io')
