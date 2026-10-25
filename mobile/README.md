# Biyokart telefon uygulamaları

Web uygulamaları HealthKit'e (iPhone) ve Health Connect'e (Android) erişemez. Bu küçük uygulamalar, kullanıcının izin verdiği sağlık verilerini doğrudan telefondan okuyup Biyokart hesabına eşitler. Kullanıcı dosya ya da JSON ile uğraşmaz.

| | iOS (`ios/`) | Android (`android/`) |
| --- | --- | --- |
| Veri kaynağı | Apple Sağlık (HealthKit). Apple Watch verisi buraya eşitlenir | Health Connect. Galaxy Watch, Pixel Watch, Garmin ve Fitbit buraya yazar |
| Okunanlar | Dinlenik nabız, nabız, HRV (SDNN), VO₂ maks, adım, aktif enerji, uyku evreleri, doğum tarihi ve cinsiyet | Dinlenik nabız, nabız, HRV (RMSSD), VO₂ maks, adım, aktif kalori, uyku evreleri |
| İlk eşitleme | Son 6 ay | Son 6 ay (geçmiş veri izni verilirse; yoksa Health Connect en fazla 30 gün verir) |
| Arka planda | HealthKit arka plan teslimi (yeni ölçüm gelince uyanır) ve 4 saatte bir `BGAppRefreshTask` | WorkManager, 6 saatte bir (arka plan okuma izni verildiyse; yoksa uygulama açılınca) |
| Gereksinim | iOS 17+, Xcode 15+, HealthKit yetkili bir Apple Developer hesabı | Android 9+ (API 28), Health Connect |

## Nasıl çalışır

1. **Eşleşme:** Kullanıcı panelde *Cihazlar › Bağla*'ya basar ve 6 haneli kod alır. Kod 10 dakika geçerlidir ve tek kullanımlıktır. Uygulamada kodu girer ya da e-posta ve şifresiyle giriş yapar. Sunucu cihaza özel bir anahtar verir (`/api/device/pair`, `/api/device/login`). Anahtar iOS'ta Keychain'de, Android'de uygulamaya özel depolamada tutulur.
2. **İzin:** Uygulama izin ekranını açar ve kullanıcı her veri türünü ayrı ayrı açar ya da kapatır. Yalnızca okuma izni istenir; hiçbir şey yazılmaz.
3. **Eşitleme:** İzin verilen veriler günlük özetlere indirgenir ve `POST /api/ingest` ile gönderilir. Ham ölçümler gönderilmez. Sonraki eşitlemelerde son 3 gün yeniden gönderilir, böylece gün içinde gelen yeni ölçümler de güncellenir. Sunucu aynı günleri üzerine yazar; çift sayım olmaz.
4. **İzin değişirse:**
   - İzni kaldırılan veri artık okunmaz ve gönderilmez.
   - Android tüm izinler kaldırılınca sunucuya bildirir; panelde "İzin geri alındı" görünür.
   - iOS gizlilik gereği hangi izinlerin verildiğini uygulamaya söylemez. Bu yüzden iOS uygulaması "veri gelen" türleri bildirir.
5. **Bağlantıyı kesme:**
   - Uygulamada "Bağlantıyı kes" anahtarı iptal eder; gönderilmiş veriler hesapta kalır.
   - Panelden bağlantı kaldırılırsa uygulama bunu ilk istekte fark eder ve oturumu kapatır.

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

## Yerelde deneme

1. Bilgisayarda sunucuyu çalıştır: `npm start` (aynı Wi-Fi ağında olun).
2. Panelde *Cihazlar › Bağla* ile kodu al. Uygulamada "Sunucu adresi" alanına `http://BILGISAYAR-IP:3000` yaz ve kodu gir.
   - iOS'ta `http://` için App Transport Security istisnası gerekir. En kolayı sunucuyu HTTPS arkasında çalıştırmaktır (ör. bir tünel servisi).

## Mağazaya göndermeden önce

- **App Store:**
  - HealthKit kullanımı App Review'da gerekçelendirilmelidir; `NSHealthShareUsageDescription` metni hazır.
  - Gizlilik politikası URL'si gerekir.
- **Google Play:**
  - Health Connect izinleri için Play Console'da **Health apps declaration** formu doldurulmalıdır.
  - Geçmiş veri ve arka plan izinleri ayrıca gerekçelendirilmelidir.
  - Uygulamadaki `PrivacyActivity` Health Connect'in istediği gizlilik açıklamasını gösterir.
