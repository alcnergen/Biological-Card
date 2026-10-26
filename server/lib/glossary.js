"use strict";

// Kavram sözlüğü: panelde "bu nedir?" açıklamaları ve Ask Biyokart'ın tanımları buradan gelir.
// Tanımlar sabit ve kaynaklıdır; yapay zekâ bunları kişinin kendi değerleriyle yorumlar ama
// tanımın kendisini uydurmaz.

const GLOSSARY = {
  hrv: {
    title: "HRV (kalp hızı değişkenliği)",
    short: "Ardışık kalp atışları arasındaki sürenin milisaniye düzeyindeki değişkenliği.",
    body: "Kalp bir metronom gibi atmaz: iki atış arasındaki süre sürekli birkaç on milisaniye değişir. Bu değişkenliği büyük ölçüde sinir sisteminin dinlenme kolu (parasempatik sistem) yönetir. Dinlenmiş, iyi toparlanmış bir bedende HRV genellikle daha yüksektir. Stres, yetersiz uyku, alkol, hastalık ve ağır antrenman ise HRV'yi düşürür.",
    measured: "Apple Watch HRV'yi SDNN olarak ölçer: gün içinde ve uykuda kısa, sessiz anlarda alınan ölçümler. Garmin, Oura ve çoğu Android saat ise RMSSD kullanır. İki ölçü farklı ölçeklerdedir; birbirleriyle ya da başka birinin değeriyle karşılaştırılmaz.",
    read: "HRV kişiye özeldir ve yaşla azalır. Anlamlı olan, senin kendi 30 günlük ortalamana göre değişimdir. Birkaç gün süren belirgin bir düşüş, bedenin toparlanmaya ihtiyacı olduğunu gösterebilir.",
    unit: "ms",
    metric: "hrv",
    sources: [
      { short: "Task Force ESC/NASPE, Circulation 1996", doi: "10.1161/01.CIR.93.5.1043" },
      { short: "Shaffer ve Ginsberg, Front Public Health 2017", doi: "10.3389/fpubh.2017.00258" },
    ],
  },
  vo2: {
    title: "VO₂ maks",
    short: "Bedeninin en yoğun eforda dakikada kilogram başına kullanabildiği en yüksek oksijen miktarı.",
    body: "Kalbin, akciğerlerin ve kasların birlikte ne kadar iyi çalıştığını gösteren kardiyorespiratuvar kondisyonun altın standart ölçüsüdür. Uzun ve sağlıklı yaşamın en güçlü göstergelerinden biridir: her 1 MET'lik artış (3,5 ml/kg/dk) tüm nedenlere bağlı ölüm riskini yaklaşık %13 düşürür.",
    measured: "Laboratuvarda maske ve koşu bandıyla ölçülür. Apple Watch ve diğer saatler ise açık havada tempolu yürüyüş, koşu ya da doğa yürüyüşü sırasında nabız ve hızdan tahmin eder. Bu tahminin birkaç birimlik hata payı vardır; tek bir değerden çok eğilimi önemlidir.",
    read: "Değer yaş ve cinsiyete göre yorumlanır. Biyokart seni aynı yaş ve cinsiyetteki insanların ortancasıyla (FRIEND kayıtları) karşılaştırır. Düzenli tempolu kardiyo ve aralıklı antrenmanla birkaç ayda yükselir.",
    unit: "ml/kg/dk",
    metric: "vo2",
    sources: [
      { short: "Kodama ve ark., JAMA 2009", doi: "10.1001/jama.2009.681" },
      { short: "Mandsager ve ark., JAMA Netw Open 2018", doi: "10.1001/jamanetworkopen.2018.3605" },
      { short: "Kaminsky ve ark., Mayo Clin Proc 2015 (FRIEND)", doi: "10.1016/j.mayocp.2015.07.026" },
    ],
  },
  cardioFitness: {
    title: "Kardiyo fitness",
    short: "VO₂ maks değerinin yaşına ve cinsiyetine göre hangi düzeyde olduğu.",
    body: "Apple Sağlık'taki \"Kardiyo Fitness\" ve Biyokart'taki kondisyon düzeyi aynı fikre dayanır: VO₂ maks tahminin, yaşıtlarının değerleriyle karşılaştırılıp düşük, ortalamanın altı, ortalama, ortalamanın üstü ya da yüksek olarak sınıflandırılır. Amerikan Kalp Derneği, kondisyonun tansiyon ve nabız gibi bir \"yaşamsal bulgu\" olarak izlenmesini önerir.",
    measured: "VO₂ maks tahmininden türetilir; ayrı bir sensör ölçümü yoktur.",
    read: "\"Düşük\" düzey, yaşıtlarının alt dilimindesin demektir ve ileride günlük işlerde zorlanma ile kalp-damar riskiyle ilişkilidir. Düşük düzeyden ortalamaya çıkmak, en büyük sağlık kazancının elde edildiği adımdır.",
    unit: null,
    metric: "vo2",
    sources: [
      { short: "Ross ve ark., AHA Bilimsel Bildirisi, Circulation 2016", doi: "10.1161/CIR.0000000000000461" },
      { short: "Kodama ve ark., JAMA 2009", doi: "10.1001/jama.2009.681" },
    ],
  },
  rhr: {
    title: "Dinlenik nabız",
    short: "Tamamen dinlenirken kalbinin dakikadaki atış sayısı.",
    body: "Erişkinlerde genel aralık 60-100 atım/dk'dır; düzenli dayanıklılık sporu yapanlarda 40-60 olağandır. Kondisyon arttıkça kalp her atışta daha fazla kan pompalar ve dinlenik nabız düşer. Büyük bir meta-analizde 60'ın üstündeki her 10 atımlık artış, ölüm riskinde yaklaşık %9 artışla ilişkili bulundu.",
    measured: "Saat, gün içinde hareketsiz olduğun anlardaki nabzından hesaplar; en güvenilir değer sabah ve uyku sırasında oluşur.",
    read: "Kendi ortalamana göre birkaç gün süren 5 atım üstü bir artış; hastalık başlangıcı, yetersiz toparlanma, alkol ya da stres işareti olabilir. Belirtiyle birlikte 50'nin altına inmesi ya da 100'ün üstünde kalması hekime danışılacak bir durumdur.",
    unit: "bpm",
    metric: "rhr",
    sources: [
      { short: "Zhang ve ark., CMAJ 2016", doi: "10.1503/cmaj.150535" },
    ],
  },
  spo2: {
    title: "Kan oksijeni (SpO₂)",
    short: "Kandaki hemoglobinin yüzde kaçının oksijen taşıdığı.",
    body: "Sağlıklı erişkinlerde deniz seviyesinde %95-100 arasıdır. Uykuda kısa süreli küçük düşüşler olağandır. Gece boyunca tekrarlayan belirgin düşüşler ise uyku apnesi gibi solunum sorunlarının işareti olabilir.",
    measured: "Saat bileğindeki kırmızı ve kızılötesi ışıkla ölçer. Bilek oturuşu, hareket ve soğuk eller ölçümü etkiler; tıbbi bir cihaz değildir.",
    read: "Tek bir düşük değer çoğu zaman ölçüm hatasıdır. Dikkat edilmesi gereken, birçok gece tekrarlayan %90 altı değerler, özellikle horlama ve gündüz uykululuğuyla birlikteyse.",
    unit: "%",
    metric: "spo2",
    sources: [
      { short: "AASM klinik uyku apnesi kılavuzu, J Clin Sleep Med 2017", doi: "10.5664/jcsm.6506" },
    ],
  },
  resp: {
    title: "Solunum hızı",
    short: "Uykudayken dakikada aldığın nefes sayısı.",
    body: "Erişkinlerde dinlenirken olağan aralık dakikada 12-20 nefestir. Kişinin kendi değeri geceden geceye oldukça sabittir. Ateşli hastalık, enfeksiyon ya da aşırı yorgunlukta yükselebilir.",
    measured: "Saat, uyku sırasında bilek hareketlerinden ve nabız sinyalinden tahmin eder.",
    read: "Kendi ortalamanın 2-3 nefes üstüne çıkan ve birkaç gece süren bir artış, bedenin bir şeyle mücadele ettiğini gösterebilir.",
    unit: "/dk",
    metric: "resp",
    sources: [],
  },
  sleepStages: {
    title: "Uyku evreleri",
    short: "Gece boyunca döngüler halinde tekrarlanan hafif, derin ve REM uykusu.",
    body: "Bir gece 4-6 döngüden oluşur. Derin uyku (N3) bedensel onarım ve büyüme hormonu için önemlidir ve gecenin ilk yarısında yoğunlaşır. REM uykusu öğrenme, bellek ve duygu düzenlemesiyle ilişkilidir ve sabaha doğru uzar. Sağlıklı erişkinlerde derin uyku kabaca uykunun %13-23'ü, REM ise %20-25'idir; yaşla derin uyku azalır.",
    measured: "Saatler evreleri hareket ve nabızdan tahmin eder. Toplam uyku süresini oldukça iyi bulurlar, ancak evre ayrımı laboratuvardaki uyku testine (polisomnografi) göre belirgin hata içerir.",
    read: "Tek bir gecenin evre dağılımına değil, haftalık ortalamaya bak. Alkol ve geç saatte yenen ağır yemek REM ve derin uykuyu belirgin biçimde azaltır.",
    unit: "%",
    metric: null,
    sources: [
      { short: "Ohayon ve ark., Sleep 2004", doi: "10.1093/sleep/27.7.1255" },
      { short: "Chinoy ve ark., Sleep 2021", doi: "10.1093/sleep/zsaa291" },
    ],
  },
  sleepDuration: {
    title: "Uyku süresi",
    short: "Bir gecede gerçekten uyuyarak geçen süre (yatakta uyanık geçen süre hariç).",
    body: "Amerikan Uyku Tıbbı Akademisi ve Uyku Araştırmaları Derneği, erişkinlerin düzenli olarak gecede en az 7 saat uyumasını önerir. Sürekli 7 saatin altında uyumak kilo artışı, diyabet, tansiyon, kalp hastalığı, depresyon ve bağışıklık zayıflığıyla ilişkilidir.",
    measured: "Saat, uyku başlangıcından uyanışa kadar uykuda geçen süreyi toplar.",
    read: "Birkaç kısa gece bir uyku borcu oluşturur; tek bir uzun gece bunu tam kapatmaz.",
    unit: "saat",
    metric: "sleepH",
    sources: [
      { short: "Watson ve ark., AASM/SRS uzlaşı raporu, Sleep 2015", doi: "10.5665/sleep.4716" },
      { short: "Hirshkowitz ve ark., NSF önerileri, Sleep Health 2015", doi: "10.1016/j.sleh.2014.12.010" },
    ],
  },
  sleepEfficiency: {
    title: "Uyku verimliliği",
    short: "Yatakta geçen sürenin yüzde kaçında gerçekten uyuduğun.",
    body: "Uyku araştırmalarında %85 ve üstü iyi kabul edilir. Düşük verimlilik; uykuya dalmakta güçlük, gece sık uyanma ya da yatakta uyanık uzun süre kalma anlamına gelir.",
    measured: "Biyokart bunu uyku süresi ile saatin kaydettiği uyanık süreden hesaplar.",
    read: "Verimlilik düşükse yatağı yalnızca uyku için kullanmak, uykun gelince yatmak ve uyanamadığında kalkıp sakin bir şey yapmak (uyku kısıtlaması ilkeleri) işe yarar.",
    unit: "%",
    metric: null,
    sources: [
      { short: "Ohayon ve ark., Sleep 2004", doi: "10.1093/sleep/27.7.1255" },
    ],
  },
  sleepRegularity: {
    title: "Uyku düzeni",
    short: "Her gün aşağı yukarı aynı saatlerde yatıp kalkıp kalkmadığın.",
    body: "Büyük bir İngiliz çalışmasında (60.000'den fazla kişi) uyku düzeninin ölüm riskini uyku süresinden bile daha güçlü öngördüğü bulundu. Hafta içi ile hafta sonu arasında saatlerin kayması (sosyal jet lag) iç saati bozar.",
    measured: "Biyokart yatış ve uyanış saatlerinin günler arasındaki oynamasını (standart sapma) dakika olarak hesaplar.",
    read: "Oynama 30 dakikanın altındaysa düzenli, 30-60 dakika arasında orta, 60 dakikanın üstündeyse düzensiz sayılır. Özellikle uyanış saatini sabitlemek düzeni en hızlı toparlar.",
    unit: "dk",
    metric: null,
    sources: [
      { short: "Windred ve ark., Sleep 2024", doi: "10.1093/sleep/zsad253" },
    ],
  },
  biologicalAge: {
    title: "Biyolojik yaş",
    short: "Bedeninin sağlık durumunun hangi takvim yaşındaki ortalama bir kişiye denk geldiği.",
    body: "Biyokart iki yöntem kullanır. Tam kan paneli varsa PhenoAge: 9 rutin kan değeri ve yaşından 10 yıllık ölüm riski, oradan da aynı riske sahip ortalama kişinin yaşı hesaplanır. Kan yoksa saatin verisindeki kondisyon, nabız, adım, uyku ve tansiyonun büyük çalışmalardaki risk etkileri yıla çevrilir.",
    measured: "Kan tahlilin ve saatinin son 30 gün verisinden hesaplanır.",
    read: "Takvim yaşından küçük olması iyidir. Tek bir sayı değil, zaman içindeki yönü önemlidir; kondisyon, uyku ve kan değerleri iyileştikçe düşer.",
    unit: "yaş",
    metric: null,
    sources: [
      { short: "Levine ve ark., Aging 2018 (PhenoAge)", doi: "10.18632/aging.101414" },
    ],
  },
  energyBank: {
    title: "Enerji bankası",
    short: "Gün içinde ne kadar enerjin kaldığını 0-100 arası gösteren tahmin.",
    body: "Gece uykuyla dolar: dolum hızını uyku süresi ve kalitesi (HRV ve dinlenik nabzın senin ortalamana göre durumu, derin + REM payı, uyku verimliliği) belirler. Gündüz uyanık kalmak, hareket ve hareketsizken yüksek seyreden nabız (stres yükü) harcar; sakin anlar biraz geri doldurur.",
    measured: "Saatinin saatlik nabız, adım ve aktif enerji verisinden ve uyku kaydından hesaplanır.",
    read: "Bu açıklanabilir bir tahmin modelidir; klinik olarak doğrulanmış bir ölçüm değildir. Günlük kararlar için bir pusula olarak kullan: düşükse hafif tut, yüksekse zorlu antrenman için iyi bir gün.",
    unit: "%",
    metric: null,
    sources: [],
  },
};

const GLOSSARY_KEYS = Object.keys(GLOSSARY);
const doiUrl = (doi) => `https://doi.org/${doi}`;

function publicGlossary() {
  return Object.fromEntries(Object.entries(GLOSSARY).map(([k, v]) => [k, { key: k, ...v, sources: v.sources.map((s) => ({ ...s, url: doiUrl(s.doi) })) }]));
}

module.exports = { GLOSSARY, GLOSSARY_KEYS, publicGlossary };
