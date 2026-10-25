# Biyokart

Akıllı saat verisini (Apple Watch, Garmin, Galaxy Watch, Fitbit) biyolojik yaş, kalp sağlığı, uyku ve toparlanma kartlarına dönüştüren web uygulaması. Tanıtım sitesi, giriş ekranı, kullanıcı paneli ve panelin içinde çalışan kart üretim aracından oluşur. Telefona ve bilgisayara uygulama olarak kurulabilir (PWA); saat boyutundaki ekranlar için ayrı bir özet görünümü vardır.

Harici bağımlılık yoktur; Node.js 20+ yeterlidir.

```
npm start          # http://localhost:3000
npm test           # birim + API testleri
npm run dev        # üretim animasyonu ~3 kat hızlı
```

Demo hesabı: `demo@biyokart.app` / `biyokart123`. Herhangi bir e-posta ve şifreyle de girilebilir; ilk girişte hesap oluşturulur, sonraki girişlerde şifre kontrol edilir.

## Sayfalar

| Yol | İçerik |
| --- | --- |
| `/` | Tanıtım sitesi |
| `/giris` | Giriş ekranı ve demo hesabı kutusu |
| `/panel` | Panel: istatistikler, kart ızgarası, kart üretim aracı (`/panel#yeni` aracı doğrudan açar) |
| `/saat` | Saat görünümü: tek bakışta biyolojik yaş, toparlanma, nabız. Dokun, kaydır ya da döner taçla geçiş yapılır |

## Veri: telefon, saat ve manuel ölçüm

Her kullanıcının sağlık verisi hesabında kalıcı olarak tutulur (`data/health/`). Farklı kaynaklar tarih bazında birleşir. Aynı günün değeri için öncelik sırası: dosya < cihaz senkronu < manuel ölçüm. Analiz son 6 aya kadar olan veriyi kullanır.

- **Telefon uygulamaları (önerilen):** `mobile/` klasöründeki iOS (HealthKit) ve Android (Health Connect) uygulamaları, kullanıcının izin verdiği verileri doğrudan telefondan okur ve arka planda eşitler. Apple Watch verisi iPhone'daki Sağlık uygulamasından; Galaxy Watch, Pixel Watch, Garmin ve Fitbit verisi Health Connect'ten gelir. Kullanıcının tek adımı sistemin "verilerimi paylaş" onayıdır: uygulama hesabı kendiliğinden oluşturur ya da paneldeki QR kodla mevcut hesaba eşleşir. Ayrıntılar: [`mobile/README.md`](mobile/README.md).
- **Dosyadan:** Apple Sağlık `export.zip`, CSV ya da JSON hesaba aktarılabilir.
- **Geliştiriciler için:** Panelden oluşturulan webhook anahtarıyla `POST /api/ingest` uç noktasına JSON gönderilebilir; Health Auto Export biçimi de kabul edilir.
- **Manuel ölçüm:** Tarihli dinlenik nabız, HRV, VO₂ maks, uyku ve adım girişi. Aynı güne yapılan girişler birleşir.

Senkron ucu `POST /api/ingest` şunları kabul eder:
- Health Auto Export JSON'u
- Apple Sağlık `export.xml` ya da `export.zip`
- CSV
- Şu sade biçim:

```json
{ "source": "Galaxy Watch",
  "days": [ { "date": "2026-10-24", "resting_hr": 57, "hrv": 62, "vo2max": 45.1,
              "sleep_hours": 7.3, "deep_sleep_min": 80, "rem_sleep_min": 95, "steps": 10234 } ] }
```

## Kart üretim aracı

1. **Veri:** Varsayılan kaynak hesaptaki birleşik saat verisidir. Bunun yerine Apple Sağlık `export.zip` / `export.xml`, CSV ya da JSON yüklenebilir (istenirse hesaba da kaydedilir), örnek veri seçilebilir ya da değerler elle girilebilir.
2. **Seçenekler:** kart türü (biyolojik yaş, kalp, uyku, toparlanma), renk teması, yaş ve cinsiyet.
3. **Üretim:** dosya akış halinde sunucuya yüklenir ve okunur. İş beş aşamadan geçer; panel ilerlemeyi her 0,8 saniyede bir sorgular. Her aşama gerçek işi yapar ve en az belirli bir süre görünür kalır, bu yüzden tam üretim yaklaşık 27 saniye sürer. Bu süre `GEN_PACE` ile ölçeklenir (`0` = beklemesiz).
4. **Sonuç:** ham veri ile üretilen kart sürüklenebilir önce/sonra görünümünde gösterilir. **Kaydet** kartı panele ekler ve istatistikleri günceller. **Yeniden üret**, aynı veriyle yeni bir tasarım varyantı üretir; dosya tekrar yüklenmez.

Biyolojik yaş; VO₂ maks, dinlenik nabız, HRV, uyku süresi ve adım sayısının yaş ve cinsiyet normlarıyla karşılaştırılmasıyla tahmin edilir (`server/lib/analyze.js`). Bu bir tahmindir, tıbbi teşhis değildir.

## Yapı

```
server/server.js        HTTP sunucusu, API, statik dosyalar
server/lib/ingest.js    Akış halinde XML/CSV/JSON ayrıştırma → günlük özetler
server/lib/analyze.js   Biyolojik yaş, kalp, uyku, toparlanma hesapları
server/lib/render.js    600×750 SVG kart çizimi
server/lib/jobs.js      Aşamalı üretim işleri
server/lib/store.js     Dosya tabanlı depo (data/)
app/                    Giriş, panel ve saat ekranları
samples/                120 günlük örnek Apple Sağlık dışa aktarımı
scripts/make-sample.js  Örnek dosyayı yeniden üretir
index.html, css/, js/   Tanıtım sitesi
manifest.webmanifest, sw.js   PWA
```

## API

Değişiklik yapan tüm istekler `X-Biyokart: 1` başlığını taşımalıdır (CSRF koruması). Oturum `HttpOnly` ve `SameSite=Lax` bir çerezde tutulur.

- `POST /api/login` `{email, password}` · `POST /api/logout` · `GET /api/me`
- `GET /api/dashboard`: kullanıcı, istatistikler, kartlar
- `GET /api/glance`: saat görünümü için özet
- `GET /api/health`: birleşik veri özeti, kaynaklar, manuel ölçümler, bağlantılar
- `POST /api/health/import?filename=`: dosyayı hesaba aktar · `POST /api/health/manual` · `DELETE /api/health/manual/:tarih` · `DELETE /api/health/sources/:anahtar`
- `POST /api/connections` `{kind: ios|android|webhook}`: anahtarı yalnızca bir kez döner · `GET`/`DELETE /api/connections/:id` (`?veri=sil` verileri de siler)
- `POST /api/connections/pair`: telefon uygulaması için 10 dakikalık 6 haneli kod · `GET /api/connections/pair/:kod`: eşleşme durumu
- `POST /api/device/pair` `{code, platform, deviceName}` · `POST /api/device/login` `{email, password, platform, deviceName}`: uygulamaya cihaz anahtarı verir
- `POST /api/device/register`: uygulama için sorusuz hesap oluşturur · `POST /api/device/pair` `{token}`: QR bağlantısıyla eşleşme
- `POST /api/device/web-login` (Bearer): panele şifresiz geçiş için 5 dakikalık tek kullanımlık bağlantı (`/giris/tek?t=…`) · `POST /api/account/claim`: kendiliğinden oluşan hesaba e-posta ve şifre ekler
- `GET`/`DELETE /api/device/me` (Bearer): bağlantı durumu ve uygulamadan bağlantıyı kesme
- `GET /api/summary` (ya da Bearer ile `/api/device/summary`): hesaptaki veriden canlı biyolojik yaş, toparlanma, uyku ve yorumlar
- Uygulama içi kartlar: `/api/device/dashboard`, `/api/device/cards/…`, `/api/device/jobs…` (Bearer) panelin aynı uçlarını kullanır
- `POST /api/ingest`: cihazlardan veri alır. Gövdedeki `permissions` alanı izin verilen veri türlerini bildirir; `days` boşsa yalnızca durum güncellenir. Çerez yerine `Authorization: Bearer <anahtar>` kullanır; anahtarlar sunucuda SHA-256 özeti olarak saklanır
- `POST /api/jobs?type=&theme=&age=&sex=&filename=&store=1`: gövde ham dosya (`application/octet-stream`, zip dahil) ya da `{account: true}` / `{sample: true}` / `{manual: {...}, store: true}`
- `GET /api/jobs/:id` · `POST /api/jobs/:id/regenerate` · `POST /api/jobs/:id/save`
- `GET /api/cards/:id/svg` (`?indir=1` dosya olarak indirir) · `DELETE /api/cards/:id`

## Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `PORT` | `3000` | Dinlenen port |
| `DATA_DIR` | `./data` | Kullanıcı, oturum ve kartların tutulduğu klasör |
| `GEN_PACE` | `1` | Üretim aşamalarının asgari süre çarpanı |
| `APPLE_TEAM_ID` | — | Tanımlıysa iOS Universal Links için `apple-app-site-association` yayınlanır |
| `ANDROID_CERT_SHA256` | — | Tanımlıysa Android App Links için `assetlinks.json` yayınlanır |
| `COOKIE_SECURE` | — | `1` ise çerez yalnızca HTTPS'te gönderilir (proxy `X-Forwarded-Proto: https` gönderiyorsa kendiliğinden açılır) |

## Bilinen sınırlar

- Saat görünümü bir web sayfasıdır. Apple Watch ve Wear OS'ta yerel bir uygulama ya da komplikasyon olarak çalışması için ayrı bir yerel uygulama gerekir.
- Web sitesi HealthKit'e ya da Health Connect'e doğrudan erişemez; otomatik eşitleme `mobile/` klasöründeki telefon uygulamalarıyla yapılır. Uygulamaların mağazalarda yayınlanması gerekir.
- 4 GB'tan büyük (ZIP64) arşivler desteklenmez; bu durumda içindeki `export.xml` çıkarılıp yüklenmelidir.
- Depo tek sunuculuk, dosya tabanlı bir yapıdır; çok sunuculu kurulum için gerçek bir veritabanına taşınmalıdır.
