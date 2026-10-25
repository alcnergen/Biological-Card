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

## Kart üretim aracı

1. **Veri:** Apple Sağlık `export.xml`, CSV ya da JSON yüklenir, örnek veri seçilir ya da değerler elle girilir.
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
- `POST /api/jobs?type=&theme=&age=&sex=&filename=`: gövde ham dosya (`application/octet-stream`) ya da `{sample: true}` / `{manual: {...}}`
- `GET /api/jobs/:id` · `POST /api/jobs/:id/regenerate` · `POST /api/jobs/:id/save`
- `GET /api/cards/:id/svg` (`?indir=1` dosya olarak indirir) · `DELETE /api/cards/:id`

## Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `PORT` | `3000` | Dinlenen port |
| `DATA_DIR` | `./data` | Kullanıcı, oturum ve kartların tutulduğu klasör |
| `GEN_PACE` | `1` | Üretim aşamalarının asgari süre çarpanı |
| `COOKIE_SECURE` | — | `1` ise çerez yalnızca HTTPS'te gönderilir (proxy `X-Forwarded-Proto: https` gönderiyorsa kendiliğinden açılır) |

## Bilinen sınırlar

- Saat görünümü bir web sayfasıdır. Apple Watch ve Wear OS'ta yerel bir uygulama ya da komplikasyon olarak çalışması için ayrı bir yerel uygulama gerekir.
- Apple Sağlık arşivi `.zip` olarak gelir; içindeki `export.xml` çıkarılıp yüklenmelidir.
- Depo tek sunuculuk, dosya tabanlı bir yapıdır; çok sunuculu kurulum için gerçek bir veritabanına taşınmalıdır.
