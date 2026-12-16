# Aralık · Görev Zamanlayıcı

Sigara aralığı, aralıklı oruç, kitap okuma… aklına ne gelirse bir zamanlayıcı kur.
Tamamen tarayıcıda çalışır (sunucu yok), veriler cihazdaki `localStorage`'da durur.

## Özellikler
- **Görev oluştur**: isim, hedef süre (saat/dk/sn), simge ve renk. Hazır şablonlar: sigara aralığı, 16:8 oruç, okuma, su, pomodoro, esneme.
- **Yuvarlak zamanlayıcı**: her görev için ilerleme halkası, kalan süre, periyot sayısı.
- **Süre dolunca**: bildirim + titreşim + ses, olay kayda yazılır. **Sen sıfırlayana kadar saymaya devam eder.**
  - "Her periyotta tekrar bildir" açıksa her hedef süresinde yeniden bildirir; kapalıysa bir kez bildirir ve fazla süreyi sayar.
- **Sıfırla**: geçen süreyi kaydeder ve sıfırdan başlatır (ör. sigara içtiğinde bas → aralıkların kaydı oluşur).
- **Kayıtlar ve istatistik**: bugünkü sıfırlama sayısı, ortalama / en uzun aralık; CSV dışa aktarma.
- **Takvime ekle (.ics)**: bir sonraki bitiş zamanı için alarmlı takvim etkinliği. Uygulama kapalıyken bile telefon ve saat (Apple Watch / Wear OS) uyarır.
- Uygulama kapalıyken dolan periyotlar, açıldığında gerçek zamanlarıyla kayda işlenir.
- PWA: ana ekrana eklenebilir, çevrimdışı çalışır, çalışırken ekranı açık tutar.

## Bildirimler hakkında
- **Android (Chrome)**: "Bildirimleri aç" → izin ver. Bildirimler eşleşmiş akıllı saate (Wear OS, Galaxy Watch vb.) otomatik yansır.
- **iPhone**: Safari'de Paylaş → **Ana Ekrana Ekle**, sonra uygulamayı oradan açıp bildirim izni ver (iOS 16.4+). Apple Watch iPhone bildirimlerini yansıtır.
- Tarayıcılar arka plandaki sayfaları bir süre sonra dondurabilir. Uygulama tamamen kapalıyken kesin uyarı için kartta **📅 Takvime ekle** kullan.

## Yayınlama
GitHub Pages `master` dalından yayınlanır: https://alcnergen.github.io/Biological-Card/zamanlayici/

## Ayarlar (⚙️)
- **Tema:** uygulama tamamen cam görünümlüdür; tonu 🌙 Koyu cam, ☀️ Açık cam ya da 🌓 Otomatik (telefonun açık/koyu ayarını izler) olabilir. Bildirimler kısa, şeffaf ve az; silah ipuçları yalnız ilk seçişte çıkar. Alttaki silah seçilir: 🔨 çekiç, 🔫 tabanca, 💦 su, 💥 pompalı, 🔪 bıçak (sürükleyerek çizik; bıçak geçtiği yolu kalıcı kazır), 🪨 taş, 👊 yumruk, 🔥 alev. Her birinin izi, sesi ve titreşimi farklıdır; izler kalıcıdır. 🧽 sünger yalnız su ve isi siler; çatlak ve çizikler camın içindedir, **🔧** ile cam değişir.
- **Ses** ve **titreşim** açılıp kapatılabilir. Android'de titreşim API'si kullanılır. iPhone'da Safari titreşime izin vermez; onun yerine iOS 18 ve sonrasında sistemin dokunsal tıkları kullanılır (yalnız dokunma anında çalışır).
- **Katlama (📖):** katlanabilir telefon gibi basılı tutunca ekran ortadan içe katlanır, menteşe oturur; bırakınca yaylanarak açılır. Her katlama ortadaki izi derinleştirir: önce ışıkta görülen hafif bir dalga, sonra gölgeli bir oluk ve kırışıklar, en sonunda katlama çizgisinde ölü pikseller. 🔧 ile ekran değişince iz gider. Ekran kırıkken katlamaya çalışırsan menteşe hattında cam ezilir, yeni çatlaklar ve kıymıklar çıkar; hasar ne kadar çoksa o kadar erken kırıklar parmağa batar: kırmızı acı parlaması, uçuşan kan damlaları ve camda kalan kanlı parmak izi (🧽 ile silinir).
- **Tam ekran (⛶):** Android ve bilgisayarda tek dokunuşla tam ekran olur, sonraki açılışlarda ilk dokunuşta geri gelir. iPhone Safari buna izin vermediğinden düğme, ana ekrana ekleme rehberini açar; ana ekrandan açılan Aralık adres çubuğu olmadan tam ekran çalışır.
- **Kayan parçalar:** zaten kırık bir yere çekiç, taş, yumruk ya da pompalıyla tekrar vurunca kırık parçalar yerinden oynar, darbe noktasına doğru itilip birbirinin üstüne biner. Altındaki çatlaklar da parçayla birlikte kayar; açılan aralık karanlık, binen kenar parlak görünür. Kırık ekranı katlamaya çalışınca menteşe hattındaki parçalar da böyle birbirine geçer ve ekran hasarı artar.
- **Su (💦)** iPhone gibi suya dayanıklı bir cama sıkılmış gibi davranır: ekrana hasar vermez, titreşmez. Yağ iten cam yüzeyde küçük boncuk damlalar oluşur, yalnız iri olanlar biraz kayar. Damlalar birkaç dakikada kuruyup kaybolur.
- Kayıtlar ekranında son 7 günün grafiği; kartları sol üstteki ⠿ tutamacından sürükleyerek sıralayabilirsin.
- **Ekran hasarı:** her vuruş silahına göre hasar ekler. %27'de ölü piksel çizgileri ve titreme, %55'te sıvı kristal akması ve renk kayması, %100'de ölü ekran. 🧽 yalnız yüzeyi temizler; kırık camı ve bozuk ekranı **🔧** düzeltir.
- **Gerçekçilik:** çatlaklar düz ilerler, uca doğru incelir ve daha önceki bir çatlağa ulaşınca durur. Kırık parçalar ışığı farklı yansıtır, darbe merkezi ezilir; taş darbesinde cam kopar. Telefon eğildikçe (ya da fare gezdikçe) kırık kenarlarda parlama kayar. Kırılmadan sonra cam kırıntılarının şıkırtısı duyulur.
- Menülerde, düğmelerde ve form alanlarında dokunuşlar cama hasar vermez.
- **Basılı tutma:** 🔫 seri atış (geri tepmeyle yukarı kayar), 💥 pompalayıp tekrar ateş, 💦 sürekli püskürtme (parmağı izler), 🔨🪨👊 bastırdıkça çatlak gıcırdayarak ilerler ve sonunda cam patlar, 🔥 yanık büyür ve ısınan cam çatlar, 🔪 sürükledikçe çizik canlı oluşur.
- **Gerçek sesler ve parçacıklar:** gerçek cam kırılma, kırıntı, silah, kovan, sekme, yumruk, bıçak ve su kayıtları; uçuşan kıymıklar, toz, namlu alevi, kıvılcım, damlacık ve duman. Kaynaklar: `sfx/CREDITS.md`.
- Cam temada çift dokunma yakınlaştırması, sayfa kayması ve basılı tutunca çıkan menüler kapalıdır.
- **✋ Kullan modu:** silah seçiliyken ekranın tamamı camdır; düğmelere ve menülere dokunuş gitmez, kazara sıfırlama olmaz. Uygulamayı kullanmak için ✋ seç. Uygulama her açılışta ✋ modunda başlar.
