"use strict";

// Dil desteği: kaynak dil Türkçedir; İngilizce çeviriler Türkçe kaynak metne göre tutulur
// (gettext yöntemi). {ad} biçimindeki yer tutucular çeviride de aynen kullanılır.
// Kişiye özel içerik üreten modüller (bulgular, sözlük, kartlar) metinlerini kendi içinde iki dilli tutar.

const LANGS = ["tr", "en"];
const DEFAULT_LANG = "en"; // Türkçe dışındaki tüm pazarlar İngilizce görür

const normalizeLang = (v) => {
  const s = String(v || "").trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith("tr")) return "tr";
  if (s.startsWith("en")) return "en";
  return null;
};

/** Accept-Language başlığındaki ilk desteklenen dil */
function fromAcceptLanguage(header) {
  for (const part of String(header || "").split(",")) {
    const l = normalizeLang(part.split(";")[0]);
    if (l) return l;
  }
  return null;
}

const locale = (lang) => (lang === "en" ? "en-US" : "tr-TR");

/** Geçerli bir IANA saat dilimi mi? */
function validTimeZone(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return null;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return null; }
}

/** Verilen saat diliminde tarih (YYYY-AA-GG) ve günün dakikası */
function localParts(date, tz = "Europe/Istanbul") {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: validTimeZone(tz) || "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// --- Sunucu mesajları (hatalar ve uyarılar) ---------------------------------------------------
const EN = {
  // Tansiyon
  "Büyük tansiyon 50 ile 300 arasında olmalı.": "Systolic pressure must be between 50 and 300.",
  "Küçük tansiyon 25 ile 200 arasında olmalı.": "Diastolic pressure must be between 25 and 200.",
  "Küçük tansiyon büyük tansiyondan düşük olmalı.": "Diastolic pressure must be lower than systolic.",
  "Nabız 20 ile 250 arasında olmalı.": "Pulse must be between 20 and 250.",
  "Ölçüm zamanı gelecekte olamaz.": "The reading time can't be in the future.",
  "Ölçüm zamanı en fazla iki yıl önce olabilir.": "The reading time can be at most two years ago.",
  "{label} ölçümünü gir.": "Enter the {label} reading.",
  "Yatarken": "lying down",
  "Ayakta 1. dakika": "standing, 1 minute",
  "Ayakta 3. dakika": "standing, 3 minutes",
  "Ölçüm bulunamadı.": "Reading not found.",
  "Test bulunamadı.": "Test not found.",
  "Ölçüm programı yok.": "No measurement program.",
  // Ritim takibi
  "Uyanıkken nabız sınırı 25 ile 60 arasında olmalı.": "The awake heart rate limit must be between 25 and 60.",
  "Geçersiz ilaç listesi.": "Invalid medication list.",
  "Bir belirti seç.": "Choose a symptom.",
  "Geçersiz zaman.": "Invalid time.",
  "Belirti zamanı gelecekte olamaz.": "The symptom time can't be in the future.",
  "Belirti zamanı en fazla bir yıl önce olabilir.": "The symptom time can be at most one year ago.",
  "Belirti bulunamadı.": "Symptom not found.",
  // Genel
  "Sunucuda bir hata oluştu.": "Something went wrong on the server.",
  "Bulunamadı.": "Not found.",
  "İstek reddedildi.": "Request rejected.",
  "İzin verilmeyen yöntem.": "Method not allowed.",
  "İstek çok büyük.": "The request is too large.",
  "Geçersiz JSON.": "Invalid JSON.",
  "Oturum açman gerekiyor.": "Please sign in.",
  "Yapılandırılmadı.": "Not configured.",
  "Desteklenmeyen dil.": "Unsupported language.",
  "Biyokart kullanıcısı": "Biyokart user",
  "Çok fazla deneme yaptın. Biraz sonra tekrar dene.": "Too many attempts. Please try again shortly.",
  "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.": "Too many attempts. Please try again in a few minutes.",
  // Hesap
  "E-posta ve şifreni gir.": "Enter your email and password.",
  "E-posta ya da şifre hatalı.": "Incorrect email or password.",
  "Geçerli bir e-posta adresi gir.": "Enter a valid email address.",
  "Şifreni gir.": "Enter your password.",
  "Şifre en az 6 karakter olmalı.": "Password must be at least 6 characters.",
  "Şifre bu e-posta için kayıtlı olanla eşleşmiyor.": "The password doesn't match the one registered for this email.",
  "Bu e-posta başka bir hesapta kayıtlı.": "This email is already used by another account.",
  // Cihazlar
  "Bağlantı bulunamadı.": "Connection not found.",
  "Geçersiz bağlantı türü.": "Invalid connection type.",
  "Geçersiz ya da iptal edilmiş cihaz anahtarı.": "Invalid or revoked device key.",
  "Kod bulunamadı.": "Code not found.",
  "Kod geçersiz.": "Invalid code.",
  "Kod geçersiz ya da süresi dolmuş. Panelden yeni kod al.": "The code is invalid or expired. Get a new code from the dashboard.",
  "En fazla 10 cihaz bağlayabilirsin. Panelden kullanmadığın bir bağlantıyı kaldır.": "You can connect up to 10 devices. Remove one you no longer use from the dashboard.",
  "Gönderilen veride tanınan bir sağlık kaydı yok.": "The data sent contains no recognizable health records.",
  // Dosyalar ve veri
  "Dosya 1 GB sınırını aşıyor.": "The file exceeds the 1 GB limit.",
  "Dosya 15 MB'tan büyük.": "The file is larger than 15 MB.",
  "Dosya boş.": "The file is empty.",
  "Dosya boş görünüyor.": "The file appears to be empty.",
  "Dosyada tanınan bir sağlık kaydı bulunamadı.": "No recognizable health records were found in the file.",
  "Dosyada tanınan bir sağlık kaydı bulunamadı. Apple Sağlık export.xml, CSV ya da JSON yükle.": "No recognizable health records were found. Upload an Apple Health export.xml, CSV or JSON file.",
  "Dosyada kullanılabilir sağlık kaydı bulunamadı.": "No usable health records were found in the file.",
  "ZIP arşivinde export.xml, CSV ya da JSON dosyası bulunamadı.": "No export.xml, CSV or JSON file was found in the ZIP archive.",
  "ZIP dosyası okunamadı: arşiv bozuk ya da eksik yüklenmiş.": "Couldn't read the ZIP file: the archive is damaged or incompletely uploaded.",
  "ZIP dosyası okunamadı: yerel başlık bozuk.": "Couldn't read the ZIP file: the local header is damaged.",
  "Bu ZIP sıkıştırma yöntemi desteklenmiyor.": "This ZIP compression method isn't supported.",
  "Bu ZIP arşivi 4 GB'tan büyük (ZIP64). İçindeki export.xml dosyasını çıkarıp doğrudan yükle.": "This ZIP archive is larger than 4 GB (ZIP64). Extract export.xml and upload it directly.",
  "CSV dosyasında tarih sütunu (date / tarih) bulunamadı.": "No date column (date) was found in the CSV file.",
  "CSV sütunları tanınmadı. Örnek: date, resting_hr, hrv, vo2max, sleep_hours, steps": "CSV columns weren't recognized. Example: date, resting_hr, hrv, vo2max, sleep_hours, steps",
  "JSON dosyası 50 MB sınırını aşıyor. Büyük dosyalar için CSV ya da XML kullan.": "The JSON file exceeds 50 MB. Use CSV or XML for large files.",
  "JSON dosyası okunamadı: geçerli bir JSON değil.": "Couldn't read the JSON file: it isn't valid JSON.",
  "JSON içinde günlük kayıt listesi (days) bulunamadı.": "No list of daily records (days) was found in the JSON.",
  "Hesabında henüz sağlık verisi yok. Cihazını bağla, dosya yükle ya da ölçüm ekle.": "Your account has no health data yet. Connect a device, upload a file or add a measurement.",
  "Son 30 günde nabız, HRV, VO₂ maks, uyku, adım ya da tansiyon verisi bulunamadı.": "No heart rate, HRV, VO₂ max, sleep, step or blood pressure data was found in the last 30 days.",
  "Bir dosya, örnek veri ya da elle ölçüm gönder.": "Send a file, sample data or a manual measurement.",
  "En az bir ölçüm gir: dinlenik nabız, HRV, VO₂ maks, uyku ya da adım.": "Enter at least one measurement: resting heart rate, HRV, VO₂ max, sleep or steps.",
  "{label} {lo} ile {hi} arasında olmalı.": "{label} must be between {lo} and {hi}.",
  "Geçerli bir tarih seç (bugün ya da geçmiş).": "Pick a valid date (today or earlier).",
  "Ölçüm bulunamadı.": "Measurement not found.",
  "Kaynak bulunamadı.": "Source not found.",
  "Yaş 18 ile 95 arasında olmalı.": "Age must be between 18 and 95.",
  // Kartlar
  "Geçersiz kart türü.": "Invalid card type.",
  "Kart bulunamadı.": "Card not found.",
  "Kart henüz hazır değil.": "The card isn't ready yet.",
  "Bu iş henüz tamamlanmadı.": "This job hasn't finished yet.",
  "Önce mevcut üretimin bitmesini bekle.": "Wait for the current generation to finish first.",
  "Aynı anda en fazla iki kart üretebilirsin. Biri bitince tekrar dene.": "You can generate up to two cards at a time. Try again when one finishes.",
  "Üretim bulunamadı ya da süresi doldu. Yeniden başlat.": "Generation not found or expired. Start again.",
  "Kart üretilirken beklenmeyen bir hata oluştu.": "Something unexpected went wrong while generating the card.",
  // Kan tahlilleri
  "Tahlil bulunamadı.": "Lab result not found.",
  "Tahlil tarihini seç (bugün ya da geçmiş).": "Pick the test date (today or earlier).",
  "En az bir kan değeri gir.": "Enter at least one blood value.",
  "{label}: geçerli bir sayı gir.": "{label}: enter a valid number.",
  "{label}: \"{unit}\" birimi desteklenmiyor.": "{label}: the unit \"{unit}\" isn't supported.",
  "{label}: {value} {unit} olağandışı görünüyor. Birimi kontrol et.": "{label}: {value} {unit} looks unusual. Check the unit.",
  // Rapor okuma
  "PDF, JPG, PNG ya da WEBP bir rapor yükle.": "Upload a PDF, JPG, PNG or WEBP report.",
  "Dosya 15 MB'tan büyük. Yalnızca sonuç sayfalarını içeren bir PDF ya da fotoğraf yükle.": "The file is larger than 15 MB. Upload a PDF or photo with only the results pages.",
  "Bu belge okunamadı. Değerleri elle girebilirsin.": "This document couldn't be read. You can enter the values manually.",
  "Bu belge bir laboratuvar raporu gibi görünmüyor.": "This document doesn't look like a lab report.",
  "Rapor okunamadı. Daha net bir PDF ya da fotoğraf dene.": "The report couldn't be read. Try a clearer PDF or photo.",
  "Rapor çok uzun; yalnızca sonuç sayfalarını yükle.": "The report is too long; upload only the results pages.",
  "Raporda Biyokart'ın tanıdığı bir değer bulunamadı.": "No values Biyokart recognizes were found in the report.",
  "Rapor okuma bu sunucuda yapılandırılmadı (ANTHROPIC_API_KEY eksik). Değerleri elle girebilirsin.": "Report reading isn't configured on this server (ANTHROPIC_API_KEY missing). You can enter the values manually.",
  "Rapor şu an okunamadı, biraz sonra tekrar dene ya da değerleri elle gir.": "The report can't be read right now. Try again shortly or enter the values manually.",
  "Bugün en fazla {n} rapor okutulabilir. Yarın tekrar dene ya da değerleri elle gir.": "You can read up to {n} reports per day. Try again tomorrow or enter the values manually.",
  // Yapay zekâ ajanları
  "Bir mesaj yaz.": "Write a message.",
  "Sohbet bulunamadı.": "Conversation not found.",
  "Bu sohbet çok uzadı. Yeni bir sohbet başlat; verilerin yeni sohbette de okunur.": "This conversation is getting long. Start a new one; your data is read there too.",
  "Bu özellik bu sunucuda yapılandırılmadı (ANTHROPIC_API_KEY eksik).": "This feature isn't configured on this server (ANTHROPIC_API_KEY missing).",
  "Bugünkü mesaj sınırına ({n}) ulaştın. Yarın devam edebilirsin.": "You've reached today's message limit ({n}). You can continue tomorrow.",
  "Bu isteğe yanıt veremiyorum. Sorunu farklı şekilde sorabilirsin.": "I can't answer that request. Try asking in a different way.",
  "Yanıtı tamamlayamadım; lütfen sorunu biraz daha daraltarak tekrar sor.": "I couldn't finish the answer; please ask a narrower question.",
  "(Yanıt uzunluk sınırında kesildi.)": "(The answer was cut off at the length limit.)",
  "Ask Biyokart, Biyokart Pro üyeliğine dahildir.": "Ask Biyokart is included in Biyokart Pro.",
  "Beslenme koçu Biyokart Pro üyeliğine dahildir.": "The nutrition coach is included in Biyokart Pro.",
  "Şu an çok yoğun, biraz sonra tekrar dene.": "It's busy right now. Please try again shortly.",
  "Şu an yanıt verilemiyor, biraz sonra tekrar dene.": "Can't answer right now. Please try again shortly.",
  "Koç şu an çok yoğun, biraz sonra tekrar dene.": "The coach is busy right now. Please try again shortly.",
  "Koça şu an ulaşılamıyor, biraz sonra tekrar dene.": "The coach can't be reached right now. Please try again shortly.",
  "Bilinmeyen araç: {name}": "Unknown tool: {name}",
  "Bilinmeyen ölçüm: {name}": "Unknown metric: {name}",
  "Bilinmeyen kavram: {name}": "Unknown topic: {name}",
  // Üyelik ve randevular
  "Ödeme altyapısı henüz bağlanmadı.": "Payments aren't set up yet.",
  "Uzman bulunamadı.": "Expert not found.",
  "Randevu bulunamadı.": "Appointment not found.",
  "Kendine randevu oluşturamazsın.": "You can't book an appointment with yourself.",
  "Bu saat artık uygun değil. Başka bir saat seç.": "This time is no longer available. Pick another time.",
  "Bu saat uygun değil; list_dietitian_slots'tan güncel bir saat seç.": "This time isn't available; pick a current time from list_dietitian_slots.",
  "Aynı anda en fazla 3 yaklaşan randevun olabilir.": "You can have at most 3 upcoming appointments.",
  "Bu randevu zaten iptal edilmiş.": "This appointment is already cancelled.",
  "Görüşme bağlantısı https:// ile başlamalı.": "The meeting link must start with https://.",
  "Seans süresi 30, 45 ya da 60 dakika olmalı.": "Session length must be 30, 45 or 60 minutes.",
  "Bu alan yalnızca diyetisyenler içindir.": "This area is for dietitians only.",
  "Bu danışan verisini paylaşmaya onay vermedi.": "This client hasn't agreed to share their data.",
  "Danışan bulunamadı.": "Client not found.",
  // Genel kaynak adları (veri kaynağı gösteriminde)
  "Elle girildi": "Manual entry",
  "Hesabındaki veri": "Your account data",
  "Sağlık verisi": "Health data",
  "Apple Sağlık": "Apple Health",
  // Takvim davetiyesi
  "Biyokart · {name} ile görüşme": "Biyokart · session with {name}",
  "Diyetisyen": "Dietitian",
  "Görüşme bağlantısı: {url}": "Meeting link: {url}",
  "Not: {note}": "Note: {note}",
  // Parametre olarak geçen ölçüm adları
  "Dinlenik nabız": "Resting heart rate",
  "Uyku": "Sleep",
  "Derin uyku": "Deep sleep",
  "Adım": "Steps",
  "Büyük tansiyon": "Systolic BP",
  "Küçük tansiyon": "Diastolic BP",
  "Kan oksijeni": "Blood oxygen",
};

const format = (s, params) => String(s).replace(/\{(\w+)\}/g, (_, k) => (params && params[k] != null ? params[k] : `{${k}}`));

/** Türkçe kaynak metni istenen dile çevirir; çevirisi olmayan metin olduğu gibi döner */
function t(lang, source, params) {
  if (lang !== "en") return format(source, params);
  const p = params && Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === "string" && EN[v] ? EN[v] : v]));
  return format(EN[source] ?? source, p);
}

/** İki dilli içerik için kısa yardımcı: L(lang)("Türkçe", "English") */
const pick = (lang) => (tr, en) => (lang === "en" ? en : tr);

module.exports = { LANGS, DEFAULT_LANG, normalizeLang, fromAcceptLanguage, locale, validTimeZone, localParts, t, format, pick, EN };
