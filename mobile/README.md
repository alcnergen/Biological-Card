# Biyokart telefon uygulamaları

Web uygulamaları HealthKit'e (iPhone) ve Health Connect'e (Android) erişemez. Bu küçük uygulamalar, kullanıcının izin verdiği sağlık verilerini doğrudan telefondan okuyup Biyokart hesabına eşitler. Kullanıcı dosya ya da JSON ile uğraşmaz.

| | iOS (`ios/`) | Android (`android/`) |
| --- | --- | --- |
| Veri kaynağı | Apple Sağlık (HealthKit). Apple Watch verisi buraya eşitlenir | Health Connect. Galaxy Watch, Pixel Watch, Garmin ve Fitbit buraya yazar |
| Okunanlar | Dinlenik nabız, nabız, HRV (SDNN), VO₂ maks, tansiyon, kan oksijeni, solunum hızı, düzensiz ritim / düşük ve yüksek nabız bildirimleri, adım, aktif enerji, uyku evreleri, doğum tarihi ve cinsiyet | Dinlenik nabız, nabız, HRV (RMSSD), VO₂ maks, tansiyon, kan oksijeni, solunum hızı, adım, aktif kalori, uyku evreleri |
| İlk eşitleme | Son 6 ay | Son 6 ay (geçmiş veri izni verilirse; yoksa Health Connect en fazla 30 gün verir) |
| Arka planda | HealthKit arka plan teslimi (yeni ölçüm gelince uyanır) ve 4 saatte bir `BGAppRefreshTask` | WorkManager, 6 saatte bir (arka plan okuma izni verildiyse; yoksa uygulama açılınca) |
| Gereksinim | iPhone ya da iPad, iOS/iPadOS 17+, Xcode 15+, HealthKit yetkili bir Apple Developer hesabı. iPad'de Apple Watch verisi iPhone'dan iCloud ile gelir | Android 9+ (API 28), Health Connect |

## Uygulamanın içindekiler

Uygulamanın altta üç sekmesi var:

- **Bugün:** Hesaptaki tüm veriden (saat, dosya, manuel ölçüm) canlı hesaplanan biyolojik yaş halkası, toparlanma, dinlenik nabız, HRV ve uyku kutucukları. Altında biyolojik yaşı neyin etkilediği ve yorumlar. Aşağı çekince önce eşitler, sonra yeniler (`GET /api/device/summary`).
- **Kartlar:** Kayıtlı kartlar ızgarası ve kart detayı (silme dahil). "+" ile yeni kart:
  1. Kart türünü ve rengini seç.
  2. Üretim sırasında ilerleme halkası ve aşamalar görünür.
  3. Sonuç ekranında kartı kaydet ya da yeniden üret.

  Panelin `cards` ve `jobs` uçları cihaz anahtarıyla kullanılır (`/api/device/cards…`, `/api/device/jobs…`).
- **Eşitleme:** Bağlantı durumu, son eşitleme, izinler ve "Bağlantıyı kes".

Kartlar sunucuda SVG olarak üretilir. SwiftUI ve Compose rastgele SVG çizemediği için kartlar küçük bir WebView (iOS'ta `WKWebView`, Android'de `WebView`) içinde, JavaScript kapalı olarak gösterilir.

## Nasıl çalışır

Kullanıcının verdiği tek karar, işletim sisteminin **"Sağlık verilerini Biyokart ile paylaş"** onayıdır. Apple ve Google bu onayı zorunlu tutar ve atlanamaz. Bunun dışında kod, sunucu adresi ya da şifre sorulmaz.

1. **Bağlanma (iki yoldan biri):**
   - **Telefondan başlarsa:** Uygulamayı açar ve **Verilerimi Biyokart ile paylaş**'a dokunur. Hesap arka planda kendiliğinden oluşur (`/api/device/register`).
   - **Panelden başlarsa:** *Cihazlar › Bağla*'daki QR kodu telefon kamerasıyla okutur (telefondaysa **Telefonumda aç**'a dokunur). Bağlantı uygulamayı açar ve uygulama o hesaba kendiliğinden eşleşir (`/api/device/pair` + `token`). Bağlantı 10 dakika geçerli ve tek kullanımlıktır.
   - **Yedek:** "Zaten hesabım var" altında 6 haneli kod ya da e-posta ve şifreyle bağlanma (`/api/device/pair` + `code`, `/api/device/login`).
   - Sunucu cihaza özel bir anahtar verir. Anahtar iOS'ta Keychain'de, Android'de uygulamaya özel depolamada tutulur.
2. **İzin:** Sistemin izin ekranı açılır; kullanıcı her veri türünü ayrı ayrı açar ya da kapatır. Yalnızca okuma izni istenir; hiçbir şey yazılmaz.
3. **Kartları görmek:** Uygulamadaki "Kartlarını panelde gör" 5 dakikalık, tek kullanımlık bir giriş bağlantısıyla paneli şifresiz açar (`/api/device/web-login`). Kendiliğinden oluşan hesaba panelden isteğe bağlı olarak e-posta ve şifre eklenebilir.
4. **Eşitleme:** İzin verilen veriler günlük özetlere indirgenir ve `POST /api/ingest` ile gönderilir. Ham ölçümler gönderilmez. Sonraki eşitlemelerde son 3 gün yeniden gönderilir, böylece gün içinde gelen yeni ölçümler de güncellenir. Sunucu aynı günleri üzerine yazar; çift sayım olmaz.
5. **İzin değişirse:**
   - İzni kaldırılan veri artık okunmaz ve gönderilmez.
   - Android tüm izinler kaldırılınca sunucuya bildirir; panelde "İzin geri alındı" görünür.
   - iOS gizlilik gereği hangi izinlerin verildiğini uygulamaya söylemez. Bu yüzden iOS uygulaması "veri gelen" türleri bildirir.
6. **Bağlantıyı kesme:**
   - Uygulamada "Bağlantıyı kes" anahtarı iptal eder; gönderilmiş veriler hesapta kalır.
   - Panelden bağlantı kaldırılırsa uygulama bunu ilk istekte fark eder ve oturumu kapatır.

Telefona yükleme adımları (ücretsiz Apple ID, TestFlight, APK): [`../KURULUM.md`](../KURULUM.md). Uygulamaları kendi sunucuna ayarlamak için `node scripts/mobile-config.js --server https://…` yeterlidir.

## iOS'u derleme

```bash
brew install xcodegen
cd mobile/ios
xcodegen generate        # Biyokart.xcodeproj oluşur
open Biyokart.xcodeproj
```

- `project.yml` içinde `DEVELOPMENT_TEAM` alanına kendi takım kimliğini yaz.
- Signing & Capabilities'de **HealthKit** yetkisinin (Background Delivery dahil) göründüğünü kontrol et.
- HealthKit simülatörde çalışır, ancak Apple Watch verisi için gerçek bir iPhone gerekir.
- Varsayılan sunucu `Info.plist` içindeki `BiyokartServerURL` değeridir; uygulamada "Sunucu adresi" alanından değiştirilebilir.

## Android'i derleme

```bash
cd mobile/android
./gradlew assembleDebug  # app/build/outputs/apk/debug/app-debug.apk
```

- Android Studio Ladybug ya da daha yenisiyle de açılabilir.
- Varsayılan sunucu `app/build.gradle.kts` içindeki `DEFAULT_SERVER` değeridir.
- Debug sürümü yerel denemeler için `http://` adreslere izin verir; release sürümü yalnızca `https://` kullanır.
- Health Connect, Android 14 ve sonrasında sistemle gelir. Daha eski sürümlerde uygulama kullanıcıyı Play Store'daki Health Connect'e yönlendirir.

## QR bağlantısının doğrudan uygulamayı açması

QR kod `https://ALAN/bagla?t=…` adresini taşır. Uygulama yüklüyse bu adres doğrudan uygulamada açılır; yüklü değilse `/bagla` sayfası uygulamayı `biyokart://` şemasıyla açmayı dener.

- **iOS (Universal Links):** Sunucuda `APPLE_TEAM_ID` ortam değişkenini tanımla; `/.well-known/apple-app-site-association` yayınlanır. `project.yml` içindeki `applinks:biyokart.app` değerini kendi alan adınla değiştir.
- **Android (App Links):** Sunucuda `ANDROID_CERT_SHA256` (imza sertifikasının SHA-256 parmak izi) tanımla; `/.well-known/assetlinks.json` yayınlanır. `AndroidManifest.xml` içindeki `biyokart.app` değerini kendi alan adınla değiştir.

## Yerelde deneme

1. Bilgisayarda sunucuyu çalıştır: `npm start` (aynı Wi-Fi ağında olun).
2. Paneli `http://BILGISAYAR-IP:3000` adresinden aç, *Cihazlar › Bağla*'daki QR kodu telefonla okut. Ya da uygulamada "Zaten hesabım var" altında sunucu adresini ve kodu gir.
   - iOS'ta `http://` için App Transport Security istisnası gerekir. En kolayı sunucuyu HTTPS arkasında çalıştırmaktır (ör. bir tünel servisi).

## Mağazaya göndermeden önce

İngilizce ve Türkçe mağaza metinleri, ekran görüntüsü notları ve bütün pazarlarda yayın öncesi kontrol listesi [`STORE.md`](STORE.md) dosyasında.


- **App Store:**
  - HealthKit kullanımı App Review'da gerekçelendirilmelidir; `NSHealthShareUsageDescription` metni hazır.
  - Gizlilik politikası URL'si gerekir.
- **Google Play:**
  - Health Connect izinleri için Play Console'da **Health apps declaration** formu doldurulmalıdır.
  - Geçmiş veri ve arka plan izinleri ayrıca gerekçelendirilmelidir.
  - Uygulamadaki `PrivacyActivity` Health Connect'in istediği gizlilik açıklamasını gösterir.
