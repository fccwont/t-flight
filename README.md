# T-Flight

Türkiye ve Yunanistan haritasında uçulan uçuş simülatörü: 32 uçak, 116 havalimanı, uçak gemisi, çok oyunculu mod. İki sürümü var:

- **Masaüstü sürümü** (`native/`): [Rain Plus Plus](https://rowrain.com/rpp) ile yazıldı, Windows'ta Vulkan, Debian'da OpenGL ile çizer, tarayıcı gerekmez. Yeni işler burada yapılıyor. Derlemek ve oynamak için: [native/README.md](native/README.md)
- **Tarayıcı sürümü**: Three.js ile, aşağıda anlatılıyor. Sivil uçaklar `flight.html`, savaş uçakları `f22.html` sayfasında. Masaüstü sürümünün uçakları bu sürümden kaydediliyor, bu yüzden ikisi de gerekli.

## Tarayıcı sürümünü çalıştırma

1. [Node.js](https://nodejs.org) kur.
2. `start.bat` dosyasına çift tıkla. Sivil uçaklar http://localhost:8080/flight.html adresinde açılır. Savaş uçakları için `f22.bat`.
3. Chrome veya Edge kullan, ekran kartı hızlandırması açık olsun.

Derleme adımı yok: dosyayı değiştir, sayfayı yenile.

## Harita

Türkiye'nin ve Yunanistan'ın tamamı, 160 kare. Harita dosyaları (3,3 GB) bu depoda yok. `T-Flight-Earth-<Bölge>.zip` dosyalarını `scenery/earth/` klasörüne çıkar. Harita yoksa oyun ada haritasıyla açılır.

## Klasörler

| Klasör | İçinde ne var |
|---|---|
| `native/src/` | masaüstü sürümünün kodu (rpp) |
| `native/linux/` | Debian için pencere, ses, klavye ve yazı katmanı (C, SDL 2) |
| `tools/native/` | masaüstü sürümünü derleme ve verisini hazırlama betikleri |
| `flight/` | uçuş fiziği ve uçakların verileri |
| `sim/world/` | arazi, su, bulut, gökyüzü, havalimanları |
| `sim/world/earth/` | Türkiye ve Yunanistan haritası |
| `sim/aircraft/`, `sim/systems/` | sivil uçaklar, kokpitler, sistemler |
| `sim/f22/` | savaş uçakları, uçak gemisi, silahlar |
| `sim/net/`, `tools/mp/` | çok oyunculu mod ve sunucusu |
| `sim/ui/` | menüler |
| `assets/` | modeller, dokular, sesler |
| `tools/gltf/` | model dönüştürme betikleri (`npm install` ister) |
| `tools/earth/` | harita hazırlama betikleri |
| `tools/app/` | Windows kurulum dosyası |
| `docs/` | tasarım notları ve kurallar |
| `vendor/` | Three.js |

## Birlikte çalışma

1. İşe başlamadan önce `git pull` yap.
2. Kendi dalını aç: `git switch -c yaptigin-is`
3. Bitince gönder ve GitHub'da pull request aç: `git push -u origin yaptigin-is`

Aynı anda aynı 3B modeli iki kişi değiştirmesin, `.glb` dosyaları birleştirilemez.
Şifre ve anahtarları `local/` klasörüne koy, o klasör GitHub'a gitmez.

## Lisans

Oyun ücretsizdir. GPL lisanslı parçalar içerdiği için kaynak kodu da aynı lisansla paylaşılır. Bazı modeller ticari kullanıma izin vermez (CC BY-NC), bu yüzden oyun satılamaz. Ayrıntılar: [CREDITS.md](CREDITS.md)
