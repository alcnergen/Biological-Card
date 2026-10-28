# Biyokart

Akıllı saat verisinden (Apple Watch, Garmin, Galaxy Watch, Fitbit) ve kan tahlillerinden **yayımlanmış tıbbi çalışmalara dayanan biyolojik yaş** hesaplayan, saatle saptanabilen durumlar için kılavuz temelli geri bildirim veren, verilerini bilen bir **beslenme koçu** ve **diyetisyen randevusu** sunan uygulama. Uygulama şu parçalardan oluşur:

- Tanıtım sitesi
- Web paneli: telefona PWA olarak da kurulabilir
- iOS ve Android uygulamaları ([`mobile/`](mobile/))
- Saat görünümü

**Telefonuna kurup denemek için: [KURULUM.md](KURULUM.md)**

Node.js 20+ gerekir. Tek bağımlılık beslenme koçu için `@anthropic-ai/sdk`'dır.

```
npm install
npm start          # http://localhost:3000
npm test           # birim + API testleri
npm run dev        # üretim animasyonu ~3 kat hızlı
```

Demo hesapları:

- `demo@biyokart.app` / `biyokart123`: saat verisi, örnek kan tahlili ve Pro üyelik.
- `diyetisyen@biyokart.app` / `biyokart123`: diyetisyen paneli.

Herhangi bir e-posta ve şifreyle de girilebilir. İlk girişte hesap oluşturulur, sonraki girişlerde şifre kontrol edilir.

## Biyolojik yaş: nasıl hesaplanır

Her katsayı hakemli bir yayından gelir. Kaynaklar `server/lib/science.js` içinde DOI'leriyle tutulur ve panelde gösterilir.

- **Kan biyolojik yaşı (PhenoAge):** [Levine ve ark., *Aging* 2018](https://doi.org/10.18632/aging.101414).
  - Kullanılan değerler: albümin, kreatinin, açlık glukozu, CRP, lenfosit %, MCV, RDW, ALP, lökosit ve takvim yaşı.
  - Bu değerlerden 10 yıllık ölüm riski, oradan da aynı riske sahip ortalama kişinin yaşı hesaplanır.
  - Son 12 ayda 9 değerin hepsi girilmişse gösterilen biyolojik yaş budur.
  - Uygulama yayımlanmış hesap örneğiyle doğrulanmıştır (`test/science.test.js`).
- **Saat verisiyle tahmin:** her ölçüm için meta-analizlerdeki tüm nedenlere bağlı ölüm risk oranı alınır. Bu oran, PhenoAge'in Gompertz sabitiyle yaş farkına çevrilir: `yıl = ln(RR) / 0,090165`.
  - VO₂ maks: [Kodama 2009](https://doi.org/10.1001/jama.2009.681), yaş normları [FRIEND 2015](https://doi.org/10.1016/j.mayocp.2015.07.026)
  - Dinlenik nabız: [Zhang 2016](https://doi.org/10.1503/cmaj.150535)
  - Adım: [Paluch 2022](https://doi.org/10.1016/S2468-2667(21)00302-9)
  - Uyku: [Cappuccio 2010](https://doi.org/10.1093/sleep/33.5.585)
  - Tansiyon: [Ettehad 2016](https://doi.org/10.1016/S0140-6736(15)01225-8)
  - Toplam etki ±12 yılla sınırlıdır.
- **Klinik bulgular** (`server/lib/findings.js`): her bulgu ilgili kılavuzun eşiğini, ne anlama geldiğini, ne yapılması gerektiğini ve kaynağını gösterir. Şiddet dört düzeydir: bilgi, izle, hekime danış, acil. Kapsanan durumlar ve kılavuzlar:
  - Bradikardi (ACC/AHA/HRS 2018)
  - Taşikardi
  - Düzensiz ritim bildirimi / olası AF (2023 AF kılavuzu)
  - Yükselmiş tansiyon, hipertansiyon ve hipertansif kriz (ESC 2024, ACC/AHA 2017)
  - Düşük gece SpO₂ ve yüksek solunum hızı
  - Kısa uyku (AASM/SRS)
  - Düşük kondisyon ve düşük adım
  - HRV düşüşü
  - Prediyabet ve diyabet (ADA 2025)
  - Kolesterol (AHA/ACC 2018), hs-CRP
  - Anemi, demir eksikliği, D vitamini, TSH

Biyokart tanı koymaz; bu her ekranda belirtilir.

## Ask Biyokart

Pro üyeler için kendi verilerini açıklayan asistan (`server/lib/ask.js`). Her ekranda sağ altta açılır; ölçümlerin yanındaki **?** düğmeleri ilgili kavramı açar.

- **Kavramlar:** HRV, VO₂ maks, kardiyo fitness, dinlenik nabız, SpO₂, solunum, uyku evreleri/süresi/verimliliği/düzeni, biyolojik yaş, enerji bankası. Tanımlar `glossary.js`'teki kaynaklı metinlerden gelir, ajan bunları uydurmaz. Genel açıklamalar herkese açıktır; Pro üyeler "Benim değerimi yorumla" ile kendi değerlerinin yorumunu alır.
- **Uyku değerlendirmesi:** süre, uyku verimliliği, derin/REM payı, yatış ve uyanış saatlerinin oynaması ve hafta sonu kayması sunucuda hesaplanır. Hedefler kılavuzlara dayanır: AASM/SRS 2015, Ohayon 2004, Windred 2024. Ajan bu ölçüleri yorumlar ve 2-3 somut adım önerir.
- **Araçlar:** `explain_metric`, `get_health_summary`, `get_metric_history`, `evaluate_sleep`, `get_energy_bank`, `get_lab_results`, `get_clinical_findings`. Hepsi salt okunurdur; ajan hiçbir şey kaydetmez.

## Tansiyon

Akıllı saat tansiyon ölçmez ve Biyokart saat verisinden tansiyon değeri **tahmin etmez**: manşetsiz yöntemlerin doğrulaması yok. Modül (`server/lib/bp.js`) manşetli aletle yapılan ölçümleri toplar. Panelde Sağlık › Tansiyon (`/panel#tansiyon`); telefonların Bugün ekranında da kart var.

- **Ölçümler tek tek saklanır** (`days[].bpReadings`: dakika, büyük, küçük, nabız). Kaynaklar:
  - Apple export
  - Health Auto Export
  - telefonların `bp_readings` alanı (Bluetooth'lu aletlerin Sağlık / Health Connect'e yazdıkları)
  - elle giriş
- **7 günlük ev ölçümü (ESC 2024):**
  - Her gün sabah (04-12) ve akşam (16-24) oturumlarında ikişer ölçüm yapılır.
  - İlk gün sayılmaz. Sonuç için ilk gün hariç en az 3 gün ve 12 ölçüm gerekir.
  - Ev eşikleri: ≥135/85 yüksek, 120-134 / 70-84 yükselmiş.
  - Telefonlar program süresince 07:30 ve 20:30'da yerel bildirimle hatırlatır.
- **Apple Watch tansiyon bildirimi:** `HKCategoryTypeIdentifierHypertensionEvent` (iOS 26.2+, Series 9+) değer taşımaz. Biyokart bu bildirimi bir olay olarak sayar ve kullanıcıyı 7 günlük ölçümle doğrulamaya çağırır.
- **Ortostatik test (Freeman ve ark. 2011):**
  - Adımlar: 5 dakika yatarken ölçüm, sonra ayağa kalkınca 1. ve 3. dakikada ölçüm.
  - Pozitif: büyük tansiyonda ≥20 (yatarken ≥140 ise ≥30) ya da küçükte ≥10 mmHg düşüş.
  - Nabzın ≥30 artması ayrıca not edilir.
  - Ritim takibindeki baş dönmesi kayıtları bu teste yönlendirir.
- **Uyarılar:**
  - **Acil:** son 7 günde ≥180/120 ölçüm (AHA/ACC 2017).
  - **Hekime danış:**
    - program sonucu ≥135/85
    - Apple bildiriminden sonra doğrulama yapılmamış olması
    - program yokken son 30 günün ortalaması yüksek
    - pozitif ortostatik test
    - düşük tansiyonla birlikte baş dönmesi
  - **İzle:** yükselmiş aralık.
  - **Ölçüm zamanı:** 40 yaş üstünde yılda bir. Gerekçe olarak yaş, hareketsizlik, gece oksijen düşüşleri ve Apple bildirimi gösterilir.
- **Rapor:** `GET /api/bp/report` hekim için yazdırılabilir bir sayfa döner.

## Ritim takibi (bradikardi)

Nabzı yavaş olanlar (sinüs bradikardisi) için izlem (`server/lib/rhythm.js`). Panelde Sağlık › Ritim takibi (`/panel#ritim`). Telefon uygulamalarının Bugün ekranında da tek dokunuşla belirti kaydı var.

- **Kılavuzlar:** ACC/AHA/HRS 2018 ve ESC 2021. İkisinde de kalp pili için kesin bir nabız ya da duraklama sınırı yok; belirleyici olan belirtinin düşük nabızla aynı anda olması. Modül bu yüzden nabzı belirti günlüğüyle eşler.
- **Veri:**
  - Telefonlar son 90 günün saatlik en düşük nabzını gönderir (`hours[].hrMin`).
  - Sunucu her günün saatlik en düşüklerini `hrLows` olarak saklar; bu, 7 günle sınırlı değildir.
  - Saatler, saatin uyku kaydına göre uyku ve uyanıklık diye ayrılır.
- **Uyarılar:**
  - **Acil:** son 7 günde bayılma ya da son 24 saatte göğüs ağrısı kaydı; ayrıca potasyum ≥6.
  - **Hekime danış:** belirti ile sınırın altındaki nabız aynı saatte; uyanıkken saat ortalaması sınırın altında; son 30 günde ≥3 düşük nabız bildirimi; düzensiz ritim bildirimi ile bradikardi birlikte (taşi-bradi); aylar içinde süren düşüş; yüksek TSH, potasyum ya da gece oksijen düşüşleri.
  - **İzle:** belirtisiz düşük dinlenik nabız ya da uyanıkken kısa düşüşler.
- **Kişisel ayarlar:** Uyanık nabız sınırı (varsayılan 40) kardiyoloğun söylediği değere göre değiştirilebilir; hekimin önerisi ve nabzı yavaşlatabilen ilaçlar kaydedilir.
- **Rapor:** `GET /api/rhythm/report` kardiyolog için yazdırılabilir bir sayfa döner. İçinde 90 günlük grafik, belirti-nabız tablosu, ilaçlar ve TSH/potasyum var.
- **Sınırlar:** Saatin optik sensörü duraklamaları ölçemez; modül Holter ya da olay kaydedicinin yerine geçmez ve tanı koymaz.

## Enerji bankası

Gün boyunca 0-100 arası bir enerji düzeyi (`server/lib/energy.js`). Panelin Genel bakış ekranında, telefon uygulamalarının Bugün ekranında ve saat görünümünde gösterilir.

- **Gece dolar.** Dolum doygunlaşan bir eğridir: `seviye = 100 − (100 − akşamki seviye) · e^(−k · uyku saati)`, `k = 0,05 + 0,30 · kalite`. Uyku kalitesi dört bileşenden oluşur:
  - HRV ve dinlenik nabzın kişinin 30 günlük ortancasına göre durumu
  - derin + REM uykunun payı
  - uyku verimliliği
- **Gündüz harcanır**, her saat için ayrı ayrı:
  - uyanık kalmanın temel maliyeti
  - hareket (aktif kalori; yoksa adımdan tahmin)
  - hareketle açıklanamayan yüksek nabız (stres yükü)
- **Sakin anlar biraz geri doldurur:** dinlenik nabza yakın, hareketsiz saatler.
- Telefon uygulamaları son 7 günün **saatlik** nabız, adım ve enerji verisini, uyanış ve yatış saatiyle gönderir. Saatlik veri yoksa günlük toplamlardan yaklaşık bir hesap yapılır.
- Bu açıklanabilir bir tahmin modelidir; klinik olarak doğrulanmış bir ölçüm değildir.

## Dil desteği

Biyokart Türkçe ve İngilizce çalışır. Türkçe kaynak dildir; desteklenmeyen dillerde uygulama İngilizce açılır.

- **Sunucu** (`server/lib/i18n.js`): Dil şu sırayla belirlenir: `X-Biyokart-Lang` başlığı, `bk_lang` çerezi, `Accept-Language`, varsayılan İngilizce. Kullanıcının seçtiği dil ve saat dilimi (`X-Biyokart-TZ`) hesabında saklanır. Hata mesajları, klinik bulgular, yorumlar, enerji bankası, kavram sözlüğü, tahlil kataloğu ve kartlar bu dilde üretilir. "Bugün" kullanıcının kendi saat dilimine göre hesaplanır. Ask Biyokart ve beslenme koçu da cevabını uygulamanın dilinde verir.
- **Web** (`app/i18n.js`, `app/i18n-en.js`): Sayfadaki Türkçe metinler sözlükten İngilizceye çevrilir. Sonradan eklenen içerik de çevrilir. Sayı içeren metinler `{n} günlük veri` gibi kalıplarla eşleşir. Dil, panelin hesap menüsünden ya da sitedeki ve giriş ekranındaki EN/TR düğmesinden değiştirilir. Yeni bir arayüz metni eklerken İngilizcesini `app/i18n-en.js` sözlüğüne de ekle.
- **iOS:** `en.lproj` ve `tr.lproj` klasörlerindeki `Localizable.strings` ve `InfoPlist.strings` dosyaları; Sağlık izni açıklaması da bunların içinde.
- **Android:** `L("Türkçe", "English")` yardımcısı kullanılır. Android 13 ve sonrasında uygulamaya özel dil seçimi `locales_config.xml` ile açılır.
- **Mağaza metinleri:** [`mobile/STORE.md`](mobile/STORE.md)

## Sayfalar

| Yol | İçerik |
| --- | --- |
| `/` | Tanıtım sitesi |
| `/giris` | Giriş ekranı ve demo hesabı kutusu |
| `/panel` | Panel: genel bakış, kart ızgarası, kart üretim aracı (`/panel#yeni` aracı doğrudan açar) |
| `/panel#saglik` | Biyolojik yaş, etkenler, klinik bulgular, haftalık eğilim grafikleri, kan tahlilleri ve kaynaklar |
| `/panel#beslenme` | Beslenme koçu (Pro) ve diyetisyen randevuları; diyetisyen hesabında "Danışanlar" paneli |
| `/saat` | Saat görünümü: tek bakışta biyolojik yaş, toparlanma, nabız. Dokun, kaydır ya da döner taçla geçiş yapılır |

## Veri: telefon, saat ve manuel ölçüm

Her kullanıcının sağlık verisi hesabında kalıcı olarak tutulur (`data/health/`). Farklı kaynaklar tarih bazında birleşir. Aynı günün değeri için öncelik sırası: dosya < cihaz senkronu < manuel ölçüm. Analiz son 6 aya kadar olan veriyi kullanır.

- **Telefon uygulamaları (önerilen):** `mobile/` klasöründeki iOS (HealthKit) ve Android (Health Connect) uygulamaları, kullanıcının izin verdiği verileri doğrudan telefondan okur ve arka planda eşitler. Apple Watch verisi iPhone'daki Sağlık uygulamasından; Galaxy Watch, Pixel Watch, Garmin ve Fitbit verisi Health Connect'ten gelir. Kullanıcının tek adımı sistemin "verilerimi paylaş" onayıdır: uygulama hesabı kendiliğinden oluşturur ya da paneldeki QR kodla mevcut hesaba eşleşir. Ayrıntılar: [`mobile/README.md`](mobile/README.md).
- **Dosyadan:** Apple Sağlık `export.zip`, CSV ya da JSON hesaba aktarılabilir.
- **Geliştiriciler için:** Panelden oluşturulan webhook anahtarıyla `POST /api/ingest` uç noktasına JSON gönderilebilir; Health Auto Export biçimi de kabul edilir.
- **Manuel ölçüm:** Tarihli dinlenik nabız, HRV, VO₂ maks, uyku ve adım girişi. Aynı güne yapılan girişler birleşir. Tansiyon (`sbp`, `dbp`) ve SpO₂ API ile de girilebilir.
- **Telefondan okunanlar:**
  - Nabız, HRV, VO₂ maks, adım ve uyku.
  - Tansiyon, kan oksijeni ve solunum hızı.
  - iOS'ta Apple Watch'un düzensiz ritim ve düşük/yüksek nabız bildirimleri.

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

Kartlardaki biyolojik yaş, yukarıda anlatılan hesaptır. Hesapta tam kan paneli varsa PhenoAge, yoksa saat verisiyle tahmin kullanılır.

## Yapı

```
server/server.js        HTTP sunucusu, API, statik dosyalar
server/lib/ingest.js    Akış halinde XML/CSV/JSON ayrıştırma → günlük özetler
server/lib/analyze.js   Analiz: metrikler, eğilim serileri, kart verisi
server/lib/science.js   PhenoAge ve yaşam tarzı yaşı (yayımlanmış katsayılar)
server/lib/findings.js  Kılavuz temelli klinik bulgular
server/lib/labs.js      Kan testi kataloğu, birim dönüşümleri, referans aralıkları
server/lib/appointments.js  Diyetisyen profili, boş saatler, randevular, .ics
server/lib/nutrition.js Beslenme koçu (Claude API, araçlarla kullanıcı verisine erişim)
server/lib/labreader.js Tahlil raporu okuyucu (PDF/fotoğraf → yapılandırılmış değerler, birim eşleme)
server/lib/agent.js     Ortak sohbet ajanı (araç döngüsü, geçmiş, günlük sınır)
server/lib/ask.js       Ask Biyokart: verileri açıklayan asistan, uyku değerlendirmesi
server/lib/glossary.js  Kaynaklı kavram sözlüğü (HRV, VO₂ maks, kardiyo fitness, uyku…)
server/lib/render.js    600×750 SVG kart çizimi
server/lib/jobs.js      Aşamalı üretim işleri
server/lib/store.js     Dosya tabanlı depo (data/)
app/                    Giriş, panel (panel.js), sağlık/beslenme/diyetisyen (care.js) ve saat ekranları
scripts/add-expert.js   Diyetisyen hesabı ekler
scripts/mobile-config.js  Telefon uygulamalarını sunucu adresine ayarlar
Dockerfile              Sunucu imajı (/data kalıcı disk)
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
- `GET /api/rhythm`: ritim takibi değerlendirmesi (seviye, uyarılar, 90 günlük seri, belirtiler, nedenler) · `POST /api/rhythm/symptoms` `{type, at, note, ecg}` · `DELETE /api/rhythm/symptoms/:id` · `PUT /api/rhythm/settings` `{awakeLow, doctorSet, doctorNote, meds, otherMeds}` · `GET /api/rhythm/report` (yazdırılabilir HTML). Telefon uygulamaları aynı uçları `/api/device/rhythm/...` altında cihaz anahtarıyla kullanır.
- `GET /api/bp`: tansiyon değerlendirmesi · `POST /api/bp/readings` `{sys, dia, pulse, at}` · `DELETE /api/bp/readings/:id` · `POST/DELETE /api/bp/program` (7 günlük ölçümü başlat/bitir) · `POST /api/bp/orthostatic` `{lying, stand1, stand3}` · `DELETE /api/bp/orthostatic/:id` · `GET /api/bp/report`. Telefonlar `/api/device/bp/...` altında kullanır.
- `GET /api/labs`: katalog, tahliller (her değer için yüksek/düşük/normal) ve rapor okumanın açık olup olmadığı (`reader`)
- `POST /api/labs/read`: gövde PDF, JPG, PNG ya da WEBP (en çok 15 MB). Yapay zekâ raporu okur, değerleri kataloğa eşler, birimleri tanır ve bir **taslak** döner. Hiçbir şey kaydedilmez; kullanıcı panelde kontrol edip `POST /api/labs` ile kaydeder. Dosya diske yazılmaz · `POST /api/labs` `{date, note, values: {anahtar: {value, unit}}}` · `DELETE /api/labs/:id`
- `GET /api/billing` · `POST /api/billing/checkout`: yalnızca `BILLING_TEST_MODE=1` iken 30 günlük Pro açar
- `GET /api/experts` · `GET /api/experts/:id/slots` · `GET`/`POST /api/appointments` `{expertId, start, note, shareData}` · `POST /api/appointments/:id/cancel` · `GET /api/appointments/:id/ics`
- Diyetisyen: `GET`/`PUT /api/expert/me` · `GET /api/expert/appointments` · `PUT /api/expert/appointments/:id/notes` · `GET /api/expert/clients/:userId` (yalnızca danışan veri paylaşımına onay verdiyse ve randevu iptal edilmediyse)
- `GET /api/glossary`: kavram sözlüğü (herkese açık)
- Ask Biyokart (Pro): `GET /api/ask` · `POST /api/ask/chat` `{conversationId, text}` → `{reply}` · `GET`/`DELETE /api/ask/:id`
- Beslenme koçu (Pro): `GET /api/nutrition` · `POST /api/nutrition/chat` `{conversationId, text}` → `{reply, proposals}` · `GET`/`DELETE /api/nutrition/:id`. Koç randevuyu yalnızca önerir; randevu kullanıcı onaylayınca `POST /api/appointments` ile oluşur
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
| `ANTHROPIC_API_KEY` | — | Beslenme koçu için. Yoksa koç kapalıdır, diğer her şey çalışır |
| `NUTRITION_DAILY_LIMIT` | `60` | Kullanıcı başına günlük koç mesajı |
| `LAB_READER_DAILY_LIMIT` | `10` | Kullanıcı başına günlük okutulabilecek tahlil raporu |
| `ASK_DAILY_LIMIT` | `60` | Kullanıcı başına günlük Ask Biyokart mesajı |
| `BILLING_TEST_MODE` | — | `1` ise Pro ödeme alınmadan açılır (yalnızca deneme) |
| `COOKIE_SECURE` | — | `1` ise çerez yalnızca HTTPS'te gönderilir (proxy `X-Forwarded-Proto: https` gönderiyorsa kendiliğinden açılır) |

## Bilinen sınırlar

- Saat görünümü bir web sayfasıdır. Apple Watch ve Wear OS'ta yerel bir uygulama ya da komplikasyon olarak çalışması için ayrı bir yerel uygulama gerekir.
- Web sitesi HealthKit'e ya da Health Connect'e doğrudan erişemez; otomatik eşitleme `mobile/` klasöründeki telefon uygulamalarıyla yapılır. Uygulamaların mağazalarda yayınlanması gerekir.
- 4 GB'tan büyük (ZIP64) arşivler desteklenmez; bu durumda içindeki `export.xml` çıkarılıp yüklenmelidir.
- Depo tek sunuculuk, dosya tabanlı bir yapıdır; çok sunuculu kurulum için gerçek bir veritabanına taşınmalıdır.
- Ödeme sağlayıcısı bağlı değildir; Pro yalnızca test modunda açılır. Mobil uygulama içinde satış için StoreKit / Play Billing gerekir.
- Randevu bildirimleri (e-posta/SMS) yoktur; randevu `.ics` ile takvime eklenir ve panelde görünür.
