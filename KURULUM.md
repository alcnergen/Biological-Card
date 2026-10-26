# Telefonuna kurup denemek

Biyokart'ı kendi telefonunda denemek üç adımdır:

1. Sunucuyu telefonun ulaşabileceği bir **HTTPS adresinde** çalıştır.
2. Uygulamaları bu adrese ayarla.
3. Uygulamayı iPhone'a Xcode'la, Android'e Android Studio'yla yükle.

Kan tahlili girişi, beslenme koçu ve diyetisyen randevusu web panelindedir. Telefon uygulamasındaki kısayollar paneli şifresiz açar. Paneli telefonda **Ana Ekrana Ekle** ile uygulama gibi de kullanabilirsin.

---

## 1. Sunucu

### A) Hızlı deneme: kendi bilgisayarında + tünel

Gerekenler: Node.js 20 ya da daha yenisi, [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (macOS'ta `brew install cloudflared`).

```bash
npm install
BILLING_TEST_MODE=1 ANTHROPIC_API_KEY=sk-ant-... npm start      # http://localhost:3000
```

Başka bir terminalde tüneli aç:

```bash
cloudflared tunnel --url http://localhost:3000
```

Çıktıdaki `https://….trycloudflare.com` adresi sunucunun adresidir. Bu yöntemin iki sınırı var:

- Bilgisayar ve tünel açık kaldığı sürece çalışır.
- Tünel her açılışta yeni bir adres verir. Adres değişince 2. adımı tekrarla ya da uygulamadaki **Sunucu adresi** alanını güncelle.

### B) Kalıcı: Docker ile bir sunucuya

Depoda bir `Dockerfile` var. Render, Railway, Fly.io ya da herhangi bir VPS'te çalışır. Tek şart, `/data` klasörüne **kalıcı bir disk** bağlamak; kullanıcılar, sağlık verileri ve randevular orada tutulur.

```bash
docker build -t biyokart .
docker run -d --name biyokart -p 3000:3000 -v biyokart-data:/data \
  -e ANTHROPIC_API_KEY=sk-ant-... -e BILLING_TEST_MODE=1 -e COOKIE_SECURE=1 biyokart
```

Önüne HTTPS veren bir proxy koy (Caddy, Nginx ya da platformun kendi alan adı).

### Ortam değişkenleri

| Değişken | Ne işe yarar |
| --- | --- |
| `ANTHROPIC_API_KEY` | Beslenme koçu ve tahlil raporu okuma için gerekli. [console.anthropic.com](https://console.anthropic.com) adresinden alınır. Tanımlı değilse koç "bu sunucuda kapalı" der; geri kalan her şey çalışır. |
| `BILLING_TEST_MODE=1` | Pro'yu ödeme almadan 30 günlüğüne açar. Yalnızca deneme içindir. |
| `NUTRITION_DAILY_LIMIT` | Kullanıcı başına günlük koç mesajı sınırı. Varsayılan 60. |
| `LAB_READER_DAILY_LIMIT` | Kullanıcı başına günlük okutulabilecek tahlil raporu. Varsayılan 10. |
| `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` | QR bağlantısının doğrudan uygulamayı açması için. Denemede gerekmez. |

---

## 2. Uygulamaları sunucu adresine ayarla

```bash
node scripts/mobile-config.js --server https://SENIN-ADRESIN --team APPLE_TAKIM_ID --free-apple
```

- `--team`: Xcode › Settings › Accounts'ta Apple ID'ni seçince görünen takım kimliği. İstersen Xcode'da elle de seçebilirsin.
- `--free-apple`: ücretli Apple Developer Program üyeliğin yoksa ekle. Associated Domains yetkisini kapatır, çünkü kişisel (ücretsiz) takımlar bu yetkiyi kullanamaz. QR kodla bağlanma yine çalışır.
- `--bundle com.adin.biyokart`: Xcode "bundle identifier is not available" derse ekle.

---

## 3a. iPhone

Gerekenler:

- Mac
- Xcode 16 ya da daha yenisi
- XcodeGen (`brew install xcodegen`)
- iOS 17 ya da daha yeni bir iPhone (ya da iPadOS 17+ bir iPad) ve kablosu

```bash
cd mobile/ios
xcodegen generate
open Biyokart.xcodeproj
```

1. Xcode'da üstteki cihaz listesinden **iPhone'unu** seç. iPhone'u ilk bağladığında "Bu bilgisayara güven" de.
2. **Biyokart** hedefi › **Signing & Capabilities** › **Team** alanında Apple ID'ni seç.
3. ▶ (Run) düğmesine bas.
4. iPhone'da **Ayarlar › Gizlilik ve Güvenlik › Geliştirici Modu**'nu aç; telefon yeniden başlar.
5. "Güvenilmeyen geliştirici" uyarısı çıkarsa: **Ayarlar › Genel › VPN ve Cihaz Yönetimi** › Apple ID'n › **Güven**.
6. Uygulamada **Verilerimi paylaş**'a dokun. Apple Sağlık izin ekranında **Tümünü Aç**'ı seç. Apple Watch verisi iPhone'daki Sağlık uygulamasından gelir; saat için ayrıca bir şey kurmana gerek yok.

**Ücretsiz Apple ID'nin sınırları:**

- Uygulama 7 gün sonra açılmaz. Xcode'dan yeniden ▶'e basınca 7 gün daha çalışır; veriler kaybolmaz.
- Aynı anda en fazla 3 uygulama yüklenebilir.
- Xcode HealthKit yetkisinin kişisel takımda kullanılamadığını söylerse ücretli üyelik gerekir.

**Ücretli üyelikle (Apple Developer Program, yıllık 99 $):**

- Uygulama süresiz çalışır.
- **TestFlight** ile kardeşin dahil 100 kişiye kadar test kullanıcısına kurulum bağlantısı gönderebilirsin. Xcode › Product › Archive › Distribute App › TestFlight.

## 3a'. iPad

Uygulama iPad'de de çalışır: aynı proje iPhone ve iPad için derlenir. iPad'de ekran yatay ve dikey döner, içerik geniş ekrana göre yerleşir. Kurulum iPhone'la aynıdır; Xcode'da cihaz olarak iPad'i seçip ▶'e basman yeterli.

Veri tarafında bilmen gereken iki şey var:

- **Apple Watch yalnızca iPhone'la eşleşir.** iPad saatin verisini doğrudan almaz. Veri, iPhone'daki Sağlık uygulamasından **iCloud** üzerinden iPad'deki Sağlık uygulamasına gelir.
  - iPadOS 17 ya da daha yenisi gerekir.
  - Hem iPhone'da hem iPad'de **Ayarlar › [adın] › iCloud › Sağlık** açık olmalı.
- **iPhone uygulamasını da kurarsan iPad'e gerek kalmaz.** İkisi aynı hesaba bağlanabilir; aynı günün verisi birleşir, iki kez sayılmaz. Ama asıl eşitlemeyi iPhone yapmalı, çünkü saatin verisi oraya ilk ve en hızlı orada gelir.

iPhone'u olmayan biri iPad'de uygulamayı yine kullanabilir. Sağlık verisi olmadığı için biyolojik yaş yalnızca **kan tahlilinden** (PhenoAge) hesaplanır; nabız ve uyku gibi değerler panelden elle girilebilir.

Web paneli de iPad'de tam çalışır: Safari'de aç, **Paylaş › Ana Ekrana Ekle** de.

## 3b. Android

Gerekenler:

- Android Studio (Ladybug ya da daha yenisi)
- Android 9 ya da daha yeni bir telefon. Health Connect Android 14 ve sonrasında sistemle gelir; daha eski sürümlerde uygulama seni Play Store'a yönlendirir.

1. Telefonda geliştirici seçeneklerini aç: **Ayarlar › Telefon hakkında › Yapı numarası**'na 7 kez dokun. Ardından **Geliştirici seçenekleri › USB hata ayıklama**'yı aç.
2. Android Studio'da **Open** ile `mobile/android` klasörünü aç. Gradle eşitlemesini bekle.
3. Telefonu USB ile bağla, üstteki listeden seç ve ▶ (Run) düğmesine bas.

Kablo kullanmadan kurmak için:

1. Android Studio'da **Build › Build App Bundle(s) / APK(s) › Build APK(s)** ile `app-debug.apk` dosyasını üret.
2. Dosyayı telefona gönder ve aç ("bilinmeyen kaynaklara izin ver").

Saatinin verisi Health Connect'e yazılıyor olmalı:

- **Samsung Health:** Ayarlar › Health Connect › eşitlemeyi aç.
- **Pixel Watch / Fitbit:** Fitbit uygulaması › Health Connect.
- **Garmin Connect:** Ayarlar › Health Connect.

Uygulamada **Verilerimi paylaş**'a dokun ve izin ekranında tüm türleri aç. **Geçmiş veri** iznini de aç; açmazsan yalnızca son 30 gün okunur.

---

## 4. Denerken

- **Demo hesapları** (sunucunun ilk açılışında kendiliğinden oluşur):
  - `demo@biyokart.app` / `biyokart123`: 4 aylık saat verisi, örnek kan tahlili ve Pro üyelik.
  - `diyetisyen@biyokart.app` / `biyokart123`: diyetisyen paneli.
- **Telefondan hesabına bağlanmak:** web panelinde **Cihazlar › Bağla**'daki QR kodu telefonun kamerasıyla okut. Uygulama yeni bir hesap açmak yerine mevcut hesabına bağlanır.
- **Kardeşinin diyetisyen hesabı.** Önce sunucuyu durdur, çünkü veri dosyasını o anda yalnızca bir süreç yazmalı:

  ```bash
  node scripts/add-expert.js --email kardesim@ornek.com --name "Dyt. Ad Soyad" --password "en-az-8-karakter" \
    --price 1500 --minutes 45 --meet https://meet.google.com/xxx-xxxx-xxx --hide-demo
  # Docker'da:
  docker stop biyokart && docker run --rm -v biyokart-data:/data biyokart \
    node scripts/add-expert.js --data /data --email ... --name ... --password ... --hide-demo && docker start biyokart
  ```

  Kardeşin bu hesapla girince **Danışanlar** sekmesini görür. Orada:
  - Çalışma saatlerini ve görüşme bağlantısını düzenler.
  - Randevuları görür.
  - Danışan veri paylaşımına onay verdiyse danışanın biyolojik yaşını, bulgularını ve kan tahlillerini görür.

---

## Canlıya çıkmadan önce

- **Ödeme:**
  - Pro üyelik şu an yalnızca `BILLING_TEST_MODE` ile açılır.
  - Web'de satış için iyzico ya da Stripe bağlanmalıdır.
  - Uygulama içinde dijital abonelik satılıyorsa Apple ve Google kendi uygulama içi satın alma sistemlerini (StoreKit / Play Billing) zorunlu tutar.
- **KVKK:**
  - Sağlık verisi özel nitelikli kişisel veridir. Açık rıza metni, aydınlatma metni ve veri işleme envanteri gerekir.
  - Uygulamadaki paylaşım onayı ve randevudaki "verilerimi diyetisyenle paylaş" onayı bunun teknik tarafıdır; hukuki metinler ayrıca hazırlanmalıdır.
  - Beslenme koçu ve tahlil raporu okuma, veriyi işlenmesi için yurt dışındaki bir yapay zekâ servisine (Anthropic) gönderir. Bu, KVKK'da yurt dışına aktarım sayılır; açık rıza metninde ayrıca belirtilmelidir.
- **Tıbbi sorumluluk:**
  - Biyokart tanı koymaz; bulgular yayımlanmış kılavuz eşiklerine dayanır ve her ekranda bu belirtilir.
  - Ürünü "tıbbi cihaz" gibi konumlandıran bir pazarlama dili kullanılmamalıdır.
- **Mağazalar:**
  - Mağazalara gönderim notları [`mobile/README.md`](mobile/README.md) dosyasındadır.
  - App Store'da HealthKit gerekçesi istenir; Google Play'de Health apps beyan formu doldurulur.
