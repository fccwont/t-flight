# T-Flight masaüstü sürümü

[Rain Plus Plus](https://rowrain.com/rpp) (rpp) ile yazılmış uçuş simülatörü. OpenGL 4.6 ile çizer, Vulkan sürümü deneniyor. Windows ve Debian aynı koddan derlenir.

Nasıl kurulduğu, hangi dosyanın ne yaptığı ve dilin tuzakları: [PLAN.md](PLAN.md) (İngilizce). `native/src` içindeki her dosyanın ilk satırı o dosyanın ne olduğunu söyler.

## Oyunun verisi

Kod bu depoda. Uçak kayıtları, harita ve modeller büyük olduğu için (8 GB) depoda değil, deponun **Releases** sayfasındaki `.deb` paketlerinin içinde:

| Paket | İçinde ne var |
|---|---|
| `t-flight` | program (Debian), havalimanları, sesler, ortak veriler |
| `t-flight-aircraft` | 30 uçak ve kokpitleri |
| `t-flight-map-west`, `t-flight-map-east` | Türkiye haritası, batı ve doğu |

Depoda çalışmak için paketleri bir klasöre indir, sonra verileri yerlerine çıkar. Windows'ta da olur, yalnız Python 3 ister:

    python tools/native/data.py <paketlerin olduğu klasör>

## Debian'da oynamak

    sudo apt install ./t-flight*.deb
    t-flight

Debian 12 veya daha yenisi ve OpenGL 4.6 bilen bir ekran kartı sürücüsü gerekir (Intel, AMD, NVIDIA). Ayarlar `~/.local/share/t-flight` klasöründe durur.

## Derlemek

rpp'nin **0.10.3** sürümü ve Node.js gerekir. Derlenen program oyun klasöründeki veriyi kullanır.

**Windows** (Git Bash, gcc olarak [WinLibs](https://winlibs.com)):

    sh tools/native/build/check.sh          # hata arar, birkaç saniye
    sh tools/native/build/win.sh test       # hızlı derlenir, yavaş çalışır
    sh tools/native/build/win.sh release    # native/build/T-Flight.exe

**Debian sürümü** (Windows'ta Git Bash + [zig](https://ziglang.org/download) 0.15 ile, ya da Debian'da gcc ile):

    sh tools/native/linux/build.sh          # native/build/T-Flight
    python tools/native/linux/deb.py native/build/T-Flight dist-debian    # .deb paketleri

`rainpack publish` komutunu kullanma, kodu herkese açar.

## Denemek

    T-Flight.exe --test=20 --ac=f15 --from=LTFM:34L:runway --shots=resimler

20 saniye uçar, resimleri klasöre yazar ve kapanır. Bütün seçenekler: `T-Flight.exe --help`

## Yeni uçak eklemek

Uçaklar tarayıcı sürümünden kaydediliyor: önce uçak orada yapılır (`docs/FIGHTER_BRIEF.md`), sonra `tools/native/capture.js` ile bir karesi kaydedilip paketlenir. Sırası PLAN.md içinde.
