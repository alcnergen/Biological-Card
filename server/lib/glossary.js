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

// İngilizce metinler; birim, ölçüm ve kaynaklar Türkçe kayıttan alınır
const GLOSSARY_EN = {
  hrv: {
    title: "HRV (heart rate variability)",
    short: "The millisecond-level variation in time between consecutive heartbeats.",
    body: "Your heart doesn't beat like a metronome: the time between two beats constantly varies by tens of milliseconds. This variation is largely controlled by the rest-and-recover branch of your nervous system (the parasympathetic system). A rested, well-recovered body usually has a higher HRV. Stress, poor sleep, alcohol, illness and hard training lower it.",
    measured: "Apple Watch measures HRV as SDNN, from short, quiet moments during the day and during sleep. Garmin, Oura and most Android watches use RMSSD. The two are on different scales and can't be compared with each other or with someone else's value.",
    read: "HRV is personal and declines with age. What matters is the change against your own 30-day average. A clear drop lasting several days can signal that your body needs to recover.",
    unit: "ms",
  },
  vo2: {
    title: "VO₂ max",
    short: "The maximum amount of oxygen your body can use per kilogram per minute at peak effort.",
    body: "It's the gold-standard measure of cardiorespiratory fitness: how well your heart, lungs and muscles work together. It's one of the strongest predictors of a long, healthy life: every 1-MET increase (3.5 ml/kg/min) lowers all-cause mortality risk by about 13%.",
    measured: "In a lab it's measured with a mask on a treadmill. Apple Watch and other watches estimate it from heart rate and pace during brisk outdoor walks, runs or hikes. The estimate has an error of a few units, so the trend matters more than any single value.",
    read: "It's interpreted by age and sex. Biyokart compares you with the median for people of your age and sex (FRIEND registry). It rises within a few months with regular brisk cardio and interval training.",
    unit: "ml/kg/min",
  },
  cardioFitness: {
    title: "Cardio fitness",
    short: "Where your VO₂ max stands for your age and sex.",
    body: "Apple Health's \"Cardio Fitness\" and Biyokart's fitness level are based on the same idea: your VO₂ max estimate is compared with your peers and classed as low, below average, average, above average or high. The American Heart Association recommends tracking fitness as a \"vital sign\", like blood pressure and heart rate.",
    measured: "Derived from your VO₂ max estimate; there's no separate sensor reading.",
    read: "\"Low\" means you're in the lower band for your peers, which is linked to difficulty with daily tasks later in life and higher cardiovascular risk. Moving from low to average is the step with the biggest health gain.",
    unit: null,
  },
  rhr: {
    title: "Resting heart rate",
    short: "How many times your heart beats per minute when you're fully at rest.",
    body: "The general adult range is 60–100 beats per minute; 40–60 is common in people who do regular endurance exercise. As fitness improves, your heart pumps more blood per beat and your resting rate falls. In a large meta-analysis, every 10-beat increase above 60 was linked to about a 9% higher mortality risk.",
    measured: "Your watch calculates it from your heart rate during still moments of the day; the most reliable values come from mornings and sleep.",
    read: "A rise of more than 5 beats over your own average that lasts several days can signal the start of an illness, poor recovery, alcohol or stress. Falling below 50 with symptoms, or staying above 100, is something to discuss with a doctor.",
    unit: "bpm",
  },
  spo2: {
    title: "Blood oxygen (SpO₂)",
    short: "The percentage of hemoglobin in your blood that is carrying oxygen.",
    body: "In healthy adults at sea level it's 95–100%. Brief small dips during sleep are normal. Repeated marked drops through the night can be a sign of breathing problems such as sleep apnea.",
    measured: "Your watch measures it with red and infrared light at the wrist. Fit, movement and cold hands affect the reading; it's not a medical device.",
    read: "A single low value is usually a measurement error. What deserves attention is values below 90% repeated over many nights, especially with snoring and daytime sleepiness.",
    unit: "%",
  },
  resp: {
    title: "Breathing rate",
    short: "How many breaths you take per minute while asleep.",
    body: "For adults at rest the normal range is 12–20 breaths per minute. Your own value is fairly stable from night to night. It can rise with fever, infection or heavy fatigue.",
    measured: "Your watch estimates it during sleep from wrist movement and the heart-rate signal.",
    read: "A rise of 2–3 breaths over your own average that lasts several nights can mean your body is fighting something.",
    unit: "/min",
  },
  sleepStages: {
    title: "Sleep stages",
    short: "Light, deep and REM sleep, repeating in cycles through the night.",
    body: "A night is made up of 4–6 cycles. Deep sleep (N3) matters for physical repair and growth hormone and is concentrated in the first half of the night. REM sleep is linked to learning, memory and emotional regulation and lengthens toward morning. In healthy adults deep sleep is roughly 13–23% of sleep and REM 20–25%; deep sleep declines with age.",
    measured: "Watches estimate stages from movement and heart rate. They measure total sleep time quite well, but stage detection has notable error compared with a lab sleep study (polysomnography).",
    read: "Look at the weekly average rather than one night's stage breakdown. Alcohol and heavy late meals clearly reduce REM and deep sleep.",
    unit: "%",
  },
  sleepDuration: {
    title: "Sleep duration",
    short: "The time actually spent asleep in a night (excluding time awake in bed).",
    body: "The American Academy of Sleep Medicine and the Sleep Research Society recommend that adults regularly sleep at least 7 hours a night. Consistently sleeping under 7 hours is linked to weight gain, diabetes, high blood pressure, heart disease, depression and weaker immunity.",
    measured: "Your watch adds up the time asleep from sleep onset to waking.",
    read: "A few short nights build up sleep debt; one long night doesn't fully pay it back.",
    unit: "hours",
  },
  sleepEfficiency: {
    title: "Sleep efficiency",
    short: "The share of your time in bed that you actually spend asleep.",
    body: "In sleep research, 85% and above is considered good. Low efficiency means trouble falling asleep, frequent waking at night, or lying awake in bed for long periods.",
    measured: "Biyokart calculates it from your sleep time and the awake time recorded by your watch.",
    read: "If efficiency is low, using the bed only for sleep, going to bed when sleepy and getting up to do something calm when you can't sleep (sleep restriction principles) help.",
    unit: "%",
  },
  sleepRegularity: {
    title: "Sleep regularity",
    short: "Whether you go to bed and get up at roughly the same times every day.",
    body: "A large UK study (over 60,000 people) found sleep regularity predicted mortality risk even more strongly than sleep duration. Shifting your times between weekdays and weekends (social jet lag) disrupts your body clock.",
    measured: "Biyokart calculates how much your bedtimes and wake times vary from day to day (standard deviation), in minutes.",
    read: "Variation under 30 minutes counts as regular, 30–60 minutes as moderate and over 60 minutes as irregular. Fixing your wake time is the fastest way to improve regularity.",
    unit: "min",
  },
  biologicalAge: {
    title: "Biological age",
    short: "The calendar age of an average person whose health matches yours.",
    body: "Biyokart uses two methods. With a full blood panel it uses PhenoAge: 9 routine blood values plus your age give a 10-year mortality risk, and from that the age of an average person with the same risk. Without blood tests, the effects of your fitness, heart rate, steps, sleep and blood pressure from large studies are converted into years.",
    measured: "Calculated from your blood tests and your watch's data from the last 30 days.",
    read: "Lower than your calendar age is good. The direction over time matters more than one number; it falls as your fitness, sleep and blood values improve.",
    unit: "years",
  },
  energyBank: {
    title: "Energy bank",
    short: "An estimate from 0 to 100 of how much energy you have left during the day.",
    body: "It recharges with sleep: the recharge rate depends on sleep duration and quality (your HRV and resting heart rate against your own average, the share of deep + REM sleep, and sleep efficiency). During the day, being awake, activity and an elevated heart rate while still (stress load) drain it; calm moments recharge it a little.",
    measured: "Calculated from your watch's hourly heart rate, steps and active energy, and your sleep record.",
    read: "It's an explainable estimate, not a clinically validated measurement. Use it as a compass for daily decisions: go easy when it's low, and a high reading is a good day for a hard workout.",
    unit: "%",
  },
};

const GLOSSARY_KEYS = Object.keys(GLOSSARY);
const doiUrl = (doi) => `https://doi.org/${doi}`;
const cite = (short, lang) => (lang === "en" ? short.replace(" ve ark.", " et al.").replace(/ ve (?=[A-Z])/, " and ").replace(", AHA Bilimsel Bildirisi,", ", AHA Scientific Statement,").replace(" uzlaşı raporu,", " consensus statement,").replace(" önerileri,", " recommendations,").replace("AASM klinik uyku apnesi kılavuzu,", "AASM clinical guideline for sleep apnea,") : short);

/** Bir kavramın istenen dildeki kaydı */
function glossaryEntry(key, lang = "tr") {
  const base = GLOSSARY[key];
  if (!base) return null;
  const text = lang === "en" ? GLOSSARY_EN[key] : base;
  return { ...base, ...text, sources: base.sources.map((s) => ({ short: cite(s.short, lang), doi: s.doi, url: doiUrl(s.doi) })) };
}

function publicGlossary(lang = "tr") {
  return Object.fromEntries(GLOSSARY_KEYS.map((k) => [k, { key: k, ...glossaryEntry(k, lang) }]));
}

module.exports = { GLOSSARY, GLOSSARY_EN, GLOSSARY_KEYS, glossaryEntry, publicGlossary };
