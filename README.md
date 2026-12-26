# T-Flight

Tarayıcıda çalışan uçuş simülatörü (Three.js). Sivil uçaklar `flight.html`, savaş uçakları `f22.html` sayfasında.

## Çalıştırma

1. [Node.js](https://nodejs.org) kur.
2. `start.bat` dosyasına çift tıkla. Sivil uçaklar http://localhost:8080/flight.html adresinde açılır. Savaş uçakları için `f22.bat`.
3. Chrome veya Edge kullan, ekran kartı hızlandırması açık olsun.

Derleme adımı yok: dosyayı değiştir, sayfayı yenile.

## Türkiye haritası

Harita dosyaları (2,5 GB) bu depoda yok. `T-Flight-Earth-<Bölge>.zip` dosyalarını `scenery/earth/` klasörüne çıkar. Harita yoksa oyun ada haritasıyla açılır.

## Klasörler

| Klasör | İçinde ne var |
|---|---|
| `flight/` | uçuş fiziği ve uçakların verileri |
| `sim/world/` | arazi, su, bulut, gökyüzü, havalimanları |
| `sim/world/earth/` | Türkiye haritası |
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
