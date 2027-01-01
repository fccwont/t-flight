# T-Flight masaüstü sürümü

[Rain Plus Plus](https://rowrain.com/rpp) (rpp) ile yazılmış uçuş simülatörü. Windows'ta Vulkan 1.3 ile, Debian'da OpenGL 4.6 ile çizer; ikisi de aynı koddan derlenir.

Nasıl kurulduğu, hangi dosyanın ne yaptığı ve dilin tuzakları: [PLAN.md](PLAN.md) (İngilizce). `native/src` içindeki her dosyanın ilk satırı o dosyanın ne olduğunu söyler.

## Oyunun verisi

Kod bu depoda. Uçak kayıtları, harita ve modeller büyük olduğu için (8 GB) depoda değil, herkese açık [indirme sayfasındaki](https://github.com/fccwont/t-flight-indir/releases/tag/debian) `.deb` paketlerinin içinde:

| Paket | İçinde ne var |
|---|---|
| `t-flight` | program (Debian), havalimanları, sesler, ortak veriler |
| `t-flight-aircraft` | 32 uçak ve kokpitleri |
| `t-flight-map-west`, `t-flight-map-east` | Türkiye haritası, batı ve doğu |
| `t-flight-map-greece` | Yunanistan haritası |

Depoda çalışmak için paketleri bir klasöre indir, sonra verileri yerlerine çıkar. Windows'ta da olur, yalnız Python 3 ister:

    python tools/native/data.py <paketlerin olduğu klasör>

## Windows'ta oynamak

[İndirme sayfasındaki](https://github.com/fccwont/t-flight-indir/releases/tag/windows) `SCHOOLR++-Setup.exe` dosyasını indir, çift tıkla, **Kur** de. Yönetici şifresi istemez. Oyun, Marmara ve Ege haritası içinde; GitHub 2 GB'tan büyük dosya almadığı için haritanın kalanı yanında iki dosya: `T-Flight-Earth-Turkiye.zip` ve `T-Flight-Earth-Yunanistan.zip`. Onları da aynı klasöre indirirsen kurulum kendisi bulur, zip'leri açman gerekmez. Sonradan indirirsen kurulumu yeniden çalıştır, yalnız eksikleri ekler.

Windows 10/11 (64 bit) ve Vulkan 1.3 ya da OpenGL 4.6 bilen bir ekran kartı gerekir.

## Debian'da oynamak

[Paketleri indir](https://github.com/fccwont/t-flight-indir/releases/tag/debian), aynı klasörde:

    sudo apt install ./t-flight*.deb
    t-flight

Debian 12 veya daha yenisi ve OpenGL 4.6 bilen bir ekran kartı sürücüsü gerekir (Intel, AMD, NVIDIA). Ayarlar `~/.local/share/t-flight` klasöründe durur.

## Derlemek

rpp'nin **0.10.3** sürümü ve Node.js gerekir. Derlenen program oyun klasöründeki veriyi kullanır.

**Windows** (Git Bash, gcc olarak [WinLibs](https://winlibs.com)):

    sh tools/native/build/check.sh          # hata arar, birkaç saniye
    sh tools/native/build/win.sh test             # hızlı derlenir, yavaş çalışır
    VK=1 sh tools/native/build/win.sh release     # native/build/T-Flight.exe (Vulkan)
    sh tools/native/build/win.sh release          # native/build/T-Flight-OpenGL.exe

OpenGL sürümü yedektir: Vulkan 1.3 açılamazsa `T-Flight.exe` yanındaki `T-Flight-OpenGL.exe` dosyasını kendisi başlatır.

İki exe'den ve veriden kurulum programı yapmak için (Windows'un kendi C# derleyicisi ve Python'da Pillow yeter):

    python tools/native/setup/pack.py dist/SCHOOLR++-Setup.exe --map=marmara,ege
    node tools/earth/pack_regions.mjs --out dist --join Turkiye=akdeniz,ic-anadolu,karadeniz,dogu-anadolu,guneydogu-anadolu

Kurulum yerine ayıklanıp açılan tek bir zip:

    python tools/native/portable.py dist/T-Flight.zip --map=marmara    # --map=all: bütün harita

**Debian sürümü** (Windows'ta Git Bash + [zig](https://ziglang.org/download) 0.15 ile, ya da Debian'da gcc ile):

    sh tools/native/linux/build.sh          # native/build/T-Flight
    python tools/native/linux/deb.py native/build/T-Flight dist-debian    # .deb paketleri

`rainpack publish` komutunu kullanma, kodu herkese açar.

## Denemek

    T-Flight.exe --test=20 --ac=f15 --from=LTFM:34L:runway --shots=resimler

20 saniye uçar, resimleri klasöre yazar ve kapanır. Bütün seçenekler: `T-Flight.exe --help`

## Yeni uçak eklemek

Uçaklar tarayıcı sürümünden kaydediliyor: önce uçak orada yapılır (`docs/FIGHTER_BRIEF.md`), sonra `tools/native/capture.js` ile bir karesi kaydedilip paketlenir. Sırası PLAN.md içinde.
