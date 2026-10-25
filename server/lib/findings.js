"use strict";

// Saat ve kan verisinden klinik kılavuzlara dayalı geri bildirimler. Teşhis koymaz; ne
// görüldüğünü, kılavuzun bunu nasıl sınıflandırdığını ve ne yapılması gerektiğini söyler.
// Şiddet: info (bilgi) < watch (izle) < consult (hekime danış) < urgent (acil)

const GUIDES = {
  brady: "ACC/AHA/HRS 2018 bradikardi kılavuzu (sinüs bradikardisi: istirahatte <50/dk)",
  tachy: "ESC 2019 SVT kılavuzu (taşikardi: >100/dk); Zhang ve ark., CMAJ 2016",
  af: "ACC/AHA/ACCP/HRS 2023 atriyal fibrilasyon kılavuzu (giyilebilir cihaz bulgusu EKG ile doğrulanmalı)",
  bp: "ESC 2024 tansiyon kılavuzu (yükselmiş: 120-139/70-89, hipertansiyon: ≥140/90; evde ≥135/85)",
  bpCrisis: "ACC/AHA 2017 tansiyon kılavuzu (hipertansif kriz: >180/120)",
  spo2: "Pulse oksimetri: normal ≥%95; AASM 2017 uyku apnesi kılavuzu (tanı uyku testiyle konur)",
  sleep: "AASM/SRS 2015 uzlaşı raporu (erişkinlerde düzenli ≥7 saat)",
  fitness: "Kodama ve ark., JAMA 2009 (düşük kondisyon: <7,9 MET ≈ <27,7 ml/kg/dk)",
  steps: "Paluch ve ark., Lancet Public Health 2022",
  ada: "ADA 2025 Diyabet Bakım Standartları (açlık glukozu 100-125 prediyabet, ≥126 diyabet; HbA1c 5,7-6,4 prediyabet, ≥6,5 diyabet)",
  lipids: "AHA/ACC 2018 kolesterol kılavuzu (LDL ≥190 mg/dL ağır hiperkolesterolemi; TG ≥500 mg/dL ağır)",
  crp: "AHA/CDC 2003 bildirisi (hs-CRP <1 düşük, 1-3 orta, >3 mg/L yüksek kardiyovasküler risk)",
  anemia: "DSÖ 2024 anemi eşikleri (erkek <13, kadın <12 g/dL)",
  ferritin: "DSÖ 2020 ferritin kılavuzu (sağlıklı erişkinde <15 µg/L demir eksikliği)",
  vitD: "Institute of Medicine 2011 (25-OH D <20 ng/mL yetersiz)",
  tsh: "Genel erişkin referans aralığı (TSH 0,4-4,0 mIU/L)",
};

const SEVERITY_ORDER = { urgent: 0, consult: 1, watch: 2, info: 3 };
const fmt = (v, d = 0) => Number(v).toLocaleString("tr-TR", { maximumFractionDigits: d, minimumFractionDigits: d });

/**
 * @param d {
 *   age, sex, rhrAvg, rhrMin (son 30 gündeki en düşük günlük dinlenik nabız), rhrMax,
 *   events: { afib, lowHr, highHr } (son 30 gün), spo2Avg, spo2Min, spo2LowNights,
 *   respAvg, bp: { sbp, dbp, n }, sleepH, vo2, steps, hrvChangePct, labs: { key: { value, date } }
 * }
 */
function clinicalFindings(d) {
  const out = [];
  const add = (f) => out.push(f);

  // --- Kalp ritmi ---
  if (d.events && d.events.afib > 0) {
    add({
      id: "afib", severity: "consult", area: "Kalp ritmi",
      title: "Düzensiz ritim bildirimi",
      detail: `Saatin son 30 günde ${d.events.afib} kez düzensiz kalp ritmi (olası atriyal fibrilasyon) bildirdi.`,
      meaning: "Atriyal fibrilasyon inme riskini artırabilen yaygın bir ritim bozukluğudur. Saatler iyi bir tarama aracıdır ama tanı koymaz; bulgunun 12 derivasyonlu EKG ya da Holter ile doğrulanması gerekir.",
      actions: ["Bir kardiyoloğa ya da aile hekimine görün; saatteki EKG kayıtlarını (varsa) yanında götür.", "Çarpıntı, nefes darlığı, baş dönmesi ya da göğüs ağrısı olursa beklemeden acile başvur."],
      source: GUIDES.af,
    });
  }

  if (d.rhrAvg != null) {
    if (d.rhrAvg < 50 || (d.rhrMin != null && d.rhrMin < 40) || (d.events && d.events.lowHr > 0)) {
      const severe = (d.rhrMin != null && d.rhrMin < 40) || (d.events && d.events.lowHr > 0);
      add({
        id: "bradycardia", severity: severe ? "consult" : "watch", area: "Kalp ritmi",
        title: "Düşük dinlenik nabız (bradikardi)",
        detail: `30 günlük ortalama dinlenik nabzın ${fmt(d.rhrAvg)}/dk${d.rhrMin != null ? `, en düşük günlük değer ${fmt(d.rhrMin)}/dk` : ""}${d.events && d.events.lowHr ? `; saat ${d.events.lowHr} kez düşük nabız bildirdi` : ""}.`,
        meaning: "Kılavuz istirahatte 50/dk altını sinüs bradikardisi olarak tanımlar. Düzenli dayanıklılık sporu yapanlarda bu genellikle iyi kondisyonun işaretidir ve zararsızdır. Belirti eşlik ediyorsa ya da nabız sürekli 40'ın altındaysa ileti sistemi sorunlarını dışlamak gerekir.",
        actions: [
          "Baş dönmesi, bayılma ya da bayılacak gibi olma, açıklanamayan yorgunluk, eforla nefes darlığı varsa hekime görün.",
          "Nabzı düşüren ilaç kullanıyorsan (beta bloker, kalsiyum kanal blokeri, digoksin) bunu hekiminle konuş.",
          severe ? "Nabız sürekli 40/dk altında olduğu için belirtin olmasa da bir EKG çektirmen önerilir." : "Düzenli spor yapıyorsan ve belirtin yoksa izlemen yeterli.",
        ],
        source: GUIDES.brady,
      });
    } else if (d.rhrAvg > 100 || (d.events && d.events.highHr > 0)) {
      add({
        id: "tachycardia", severity: "consult", area: "Kalp ritmi",
        title: "Yüksek dinlenik nabız (taşikardi)",
        detail: `30 günlük ortalama dinlenik nabzın ${fmt(d.rhrAvg)}/dk${d.events && d.events.highHr ? `; saat ${d.events.highHr} kez istirahatte yüksek nabız bildirdi` : ""}.`,
        meaning: "İstirahatte 100/dk üzeri taşikardi kabul edilir. Ateş, kansızlık, tiroid fazla çalışması, dehidratasyon, kafein, stres ya da ritim bozuklukları neden olabilir.",
        actions: ["Hekime görün; tam kan sayımı ve TSH istenebilir.", "Göğüs ağrısı, bayılma ya da nefes darlığı eşlik ederse acile başvur."],
        source: GUIDES.tachy,
      });
    } else if (d.rhrAvg >= 80) {
      add({
        id: "rhr-high", severity: "watch", area: "Kalp ritmi",
        title: "Dinlenik nabız ortalamanın üzerinde",
        detail: `30 günlük ortalama ${fmt(d.rhrAvg)}/dk.`,
        meaning: "Meta-analizde 80/dk üzerindeki dinlenik nabız, en düşük gruba göre %45 daha yüksek tüm nedenlere bağlı ölüm riskiyle ilişkili bulundu. Düzenli aerobik egzersiz dinlenik nabzı birkaç ayda düşürür.",
        actions: ["Haftada en az 150 dakika orta yoğunlukta aerobik egzersiz hedefle.", "Kafein, alkol, uyku ve stresi gözden geçir."],
        source: GUIDES.tachy,
      });
    }
  }

  // --- Tansiyon ---
  if (d.bp && d.bp.n > 0) {
    const { sbp, dbp, n } = d.bp;
    const few = n < 3 ? ` Yalnızca ${n} ölçüm var; kılavuz tanı için birden fazla günde tekrarlanan ölçüm ister.` : "";
    if (sbp > 180 || dbp > 120) {
      add({
        id: "bp-crisis", severity: "urgent", area: "Tansiyon",
        title: "Çok yüksek tansiyon",
        detail: `Son ölçümlerinin ortalaması ${fmt(sbp)}/${fmt(dbp)} mmHg.${few}`,
        meaning: "Bu düzey hipertansif kriz sınırının üzerindedir. Baş ağrısı, göğüs ağrısı, görme bozukluğu, güçsüzlük ya da konuşma bozukluğu organ hasarı belirtisi olabilir.",
        actions: ["5 dakika dinlenip yeniden ölç.", "Yüksek kalırsa ya da yukarıdaki belirtilerden biri varsa hemen 112'yi ara ya da acile başvur."],
        source: GUIDES.bpCrisis,
      });
    } else if (sbp >= 140 || dbp >= 90) {
      add({
        id: "hypertension", severity: "consult", area: "Tansiyon",
        title: "Hipertansiyon aralığında tansiyon",
        detail: `Son 30 günde ${n} ölçümün ortalaması ${fmt(sbp)}/${fmt(dbp)} mmHg.${few}`,
        meaning: "ESC 2024'e göre ≥140/90 mmHg hipertansiyondur (evde ölçümde eşik 135/85). Tedavi edilmeyen yüksek tansiyon kalp krizi, inme ve böbrek hastalığı riskini artırır; sistolikteki her 10 mmHg düşüş tüm nedenlere bağlı ölüm riskini yaklaşık %13 azaltır.",
        actions: [
          "Bir hekime görün; tanı için ev ya da 24 saatlik ambulatuvar ölçüm istenebilir.",
          "Ölçümü sabah ve akşam, 5 dakika dinlendikten sonra, kol kalp hizasında yap.",
          "Tuzu azalt (günde <5 g), kilo ve alkolü kontrol et, düzenli egzersiz yap.",
        ],
        source: GUIDES.bp,
      });
    } else if (sbp >= 120 || dbp >= 70) {
      add({
        id: "bp-elevated", severity: "watch", area: "Tansiyon",
        title: "Yükselmiş tansiyon",
        detail: `Son 30 günde ${n} ölçümün ortalaması ${fmt(sbp)}/${fmt(dbp)} mmHg.${few}`,
        meaning: "ESC 2024 bu aralığı (120-139/70-89) \"yükselmiş tansiyon\" olarak sınıflar. Henüz hipertansiyon değildir ama yaşam tarzı değişikliğiyle düşürülmesi önerilir; yüksek riskli kişilerde ilaç da düşünülebilir.",
        actions: ["Tuz, kilo, alkol ve hareket hedeflerine odaklan.", "Yılda en az bir kez ölçümünü tekrarla; diyabet ya da böbrek hastalığın varsa hekimine danış."],
        source: GUIDES.bp,
      });
    }
  }

  // --- Oksijen ve solunum ---
  if (d.spo2Avg != null) {
    if (d.spo2Avg < 94 || (d.spo2LowNights || 0) >= 3) {
      add({
        id: "spo2", severity: "consult", area: "Solunum ve uyku",
        title: "Kan oksijeni düşük seyrediyor",
        detail: `Ortalama SpO₂ %${fmt(d.spo2Avg)}${d.spo2Min != null ? `, en düşük %${fmt(d.spo2Min)}` : ""}${d.spo2LowNights ? `; ${d.spo2LowNights} gece %90'ın altına indi` : ""}.`,
        meaning: "Sağlıklı erişkinde SpO₂ genellikle %95 ve üzeridir. Gece tekrarlayan düşüşler uyku apnesine işaret edebilir. Bilekten ölçüm hareket ve dolaşımdan etkilenir, tanı uyku testiyle konur.",
        actions: ["Horlama, tanıklı nefes durması, sabah baş ağrısı ya da gündüz uykululuğu varsa uyku testi için hekime görün.", "Dinlenirken %92'nin altında ve nefes darlığıyla birlikteyse acile başvur."],
        source: GUIDES.spo2,
      });
    }
  }
  if (d.respAvg != null && d.respAvg > 20) {
    add({
      id: "resp", severity: "watch", area: "Solunum ve uyku",
      title: "Uykuda solunum hızı yüksek",
      detail: `Uykudaki ortalama solunum hızın ${fmt(d.respAvg, 1)}/dk.`,
      meaning: "Erişkinde dinlenirken 12-20/dk normaldir. Yükselme enfeksiyon, ateş, astım ya da kalp-akciğer sorunlarında görülebilir.",
      actions: ["Ateş, öksürük ya da nefes darlığı eşlik ediyorsa hekime görün."],
      source: "Genel erişkin solunum hızı aralığı (12-20/dk)",
    });
  }

  // --- Uyku, kondisyon, hareket ---
  if (d.sleepH != null && d.sleepH < 7) {
    add({
      id: "sleep-short", severity: d.sleepH < 6 ? "consult" : "watch", area: "Solunum ve uyku",
      title: "Uyku süresi önerinin altında",
      detail: `Son 30 günde gecede ortalama ${fmt(d.sleepH, 1)} saat uyuyorsun.`,
      meaning: "Erişkinler için düzenli olarak gecede en az 7 saat önerilir. Kronik kısa uyku kilo artışı, diyabet, yüksek tansiyon, kalp hastalığı ve depresyonla ilişkilidir; meta-analizde kısa uyku ölüm riskini %12 artırdı.",
      actions: ["Her gün aynı saatte yat ve kalk.", "Yatmadan 6 saat önce kafeini, 3 saat önce ağır yemeği bırak.", d.sleepH < 6 ? "Yeterli fırsata rağmen uyuyamıyorsan uykusuzluk için hekime danış." : "Hafta sonu telafisi yerine her gece 30 dakika erken yatmayı dene."],
      source: GUIDES.sleep,
    });
  }
  if (d.vo2 != null && d.vo2 < 27.7) {
    add({
      id: "fitness-low", severity: "watch", area: "Kondisyon",
      title: "Kardiyorespiratuvar kondisyon düşük",
      detail: `VO₂ maks tahminin ${fmt(d.vo2, 1)} ml/kg/dk (≈${fmt(d.vo2 / 3.5, 1)} MET).`,
      meaning: "Meta-analizde 7,9 MET altı düşük kondisyon grubuydu ve kondisyondaki her 1 MET artış ölüm riskinde %13 azalmayla ilişkiliydi. Kondisyon en hızlı iyileşen risk faktörlerinden biridir.",
      actions: ["Haftada 3 gün, 30-45 dakika tempolu yürüyüş, bisiklet ya da yüzme ile başla.", "Kalp hastalığın ya da göğüs ağrın varsa egzersize başlamadan önce hekimine danış."],
      source: GUIDES.fitness,
    });
  }
  if (d.steps != null && d.steps < 5000) {
    add({
      id: "steps-low", severity: "watch", area: "Kondisyon",
      title: "Günlük hareket az",
      detail: `Günde ortalama ${fmt(d.steps)} adım atıyorsun.`,
      meaning: "Günlük adım arttıkça ölüm riski azalıyor; fayda 60 yaş altında 8.000-10.000, 60 yaş üstünde 6.000-8.000 adımda düzleşiyor. En düşük grup (ortanca ~3.500 adım) en yüksek riske sahipti.",
      actions: ["Her hafta günlük ortalamana 1.000 adım ekle.", "Telefon görüşmelerini ve kısa mesafeleri yürüyerek yap."],
      source: GUIDES.steps,
    });
  }
  if (d.hrvChangePct != null && d.hrvChangePct <= -20) {
    add({
      id: "hrv-drop", severity: "info", area: "Toparlanma",
      title: "HRV belirgin düştü",
      detail: `Son 7 günlük HRV ortalaman önceki 30 güne göre %${fmt(Math.abs(d.hrvChangePct))} düşük.`,
      meaning: "HRV'deki ani düşüş yetersiz toparlanma, yoğun antrenman, hastalık başlangıcı, alkol ya da stresle ilişkili olabilir.",
      actions: ["Birkaç gün yoğun antrenmanı hafiflet, uykuya öncelik ver.", "Ateş ya da hastalık belirtisi varsa dinlen."],
      source: "HRV izlemi; kişinin kendi bazal değerine göre yorumlanır",
    });
  }

  // --- Kan testleri ---
  const L = d.labs || {};
  const lab = (k) => (L[k] ? L[k].value : null);
  const glu = lab("glucose") != null ? lab("glucose") * 18.016 : null; // mg/dL
  const a1c = lab("hba1c");
  if ((glu != null && glu >= 126) || (a1c != null && a1c >= 6.5)) {
    add({
      id: "diabetes", severity: "consult", area: "Kan şekeri",
      title: "Diyabet aralığında kan şekeri",
      detail: [glu != null && `Açlık glukozu ${fmt(glu)} mg/dL`, a1c != null && `HbA1c %${fmt(a1c, 1)}`].filter(Boolean).join(", ") + ".",
      meaning: "ADA'ya göre açlık glukozu ≥126 mg/dL ya da HbA1c ≥%6,5 diyabet aralığıdır. Tanı için (belirgin belirti yoksa) testin tekrarlanması gerekir.",
      actions: ["Bir dahiliye ya da endokrinoloji hekimine görün.", "Diyetisyenle karbonhidrat kalitesi ve öğün düzeni üzerine çalış."],
      source: GUIDES.ada,
    });
  } else if ((glu != null && glu >= 100) || (a1c != null && a1c >= 5.7)) {
    add({
      id: "prediabetes", severity: "watch", area: "Kan şekeri",
      title: "Prediyabet aralığında kan şekeri",
      detail: [glu != null && `Açlık glukozu ${fmt(glu)} mg/dL`, a1c != null && `HbA1c %${fmt(a1c, 1)}`].filter(Boolean).join(", ") + ".",
      meaning: "Prediyabet, diyabet riskini belirgin artırır ama geri döndürülebilir: %5-7 kilo kaybı ve haftada 150 dakika egzersiz diyabete geçişi yaklaşık yarıya indirir (DPP çalışması).",
      actions: ["Rafine karbonhidrat ve şekerli içecekleri azalt, lifli besinleri artır.", "Yılda bir kez açlık glukozu ve HbA1c'yi tekrarlat."],
      source: GUIDES.ada,
    });
  }
  const ldl = lab("ldl");
  const tg = lab("triglycerides");
  if ((ldl != null && ldl >= 190) || (tg != null && tg >= 500)) {
    add({
      id: "lipids-severe", severity: "consult", area: "Kolesterol",
      title: "Belirgin yüksek kolesterol/trigliserid",
      detail: [ldl != null && `LDL ${fmt(ldl)} mg/dL`, tg != null && `trigliserid ${fmt(tg)} mg/dL`].filter(Boolean).join(", ") + ".",
      meaning: "LDL ≥190 mg/dL ağır hiperkolesterolemidir ve genellikle yaşam tarzı değişikliğine ek olarak ilaç gerektirir; ailesel hiperkolesterolemi açısından değerlendirilmelidir. Trigliserid ≥500 mg/dL pankreatit riski taşır.",
      actions: ["Bir hekime görün; ailende erken kalp hastalığı varsa belirt.", "Doymuş yağ ve şekeri azalt, alkolü bırak."],
      source: GUIDES.lipids,
    });
  } else if ((ldl != null && ldl >= 160) || (tg != null && tg >= 150)) {
    add({
      id: "lipids", severity: "watch", area: "Kolesterol",
      title: "Kolesterol/trigliserid yüksek",
      detail: [ldl != null && `LDL ${fmt(ldl)} mg/dL`, tg != null && `trigliserid ${fmt(tg)} mg/dL`].filter(Boolean).join(", ") + ".",
      meaning: "Hedef değerler kişinin toplam kardiyovasküler riskine göre belirlenir. Yaşam tarzı değişiklikleri LDL'yi %10-20, trigliseridi daha fazla düşürebilir.",
      actions: ["Kişisel risk hesabı ve hedef için hekimine danış.", "Diyetisyenle Akdeniz tipi beslenme planı yap."],
      source: GUIDES.lipids,
    });
  }
  const crp = lab("crp");
  if (crp != null && crp > 10) {
    add({
      id: "crp-high", severity: "consult", area: "İltihap",
      title: "CRP belirgin yüksek",
      detail: `CRP ${fmt(crp, 1)} mg/L.`,
      meaning: "10 mg/L üzeri CRP genellikle aktif bir enfeksiyon ya da iltihabi hastalığı gösterir; kardiyovasküler risk değerlendirmesi için uygun değildir. PhenoAge'i de geçici olarak yükseltebilir.",
      actions: ["Hastaysan iyileştikten 2-3 hafta sonra tekrarlat.", "Açıklanamayan yükseklikte hekime görün."],
      source: GUIDES.crp,
    });
  } else if (crp != null && crp > 3) {
    add({
      id: "crp", severity: "watch", area: "İltihap",
      title: "hs-CRP yüksek risk aralığında",
      detail: `CRP ${fmt(crp, 1)} mg/L.`,
      meaning: "3 mg/L üzeri hs-CRP yüksek kardiyovasküler risk grubuyla ilişkilidir. Fazla kilo, sigara, hareketsizlik ve kötü uyku düzeyini artırır.",
      actions: ["İki hafta arayla tekrarlanan ölçümlerin ortalaması daha güvenilirdir.", "Kilo, egzersiz ve beslenme düzenlemesi CRP'yi düşürür."],
      source: GUIDES.crp,
    });
  }
  const hb = lab("hemoglobin");
  if (hb != null && hb < (d.sex === "f" ? 12 : 13)) {
    add({
      id: "anemia", severity: "consult", area: "Kan sayımı",
      title: "Hemoglobin düşük (anemi)",
      detail: `Hemoglobin ${fmt(hb, 1)} g/dL.`,
      meaning: "DSÖ eşiğinin altındaki hemoglobin anemidir. En sık neden demir eksikliğidir ama B12/folat eksikliği, kan kaybı ve kronik hastalıklar da araştırılmalıdır. Anemi yorgunluk, çarpıntı ve düşük kondisyona yol açar.",
      actions: ["Hekime görün; ferritin, B12 ve folat istenebilir.", "Siyah dışkı ya da belirgin kan kaybı varsa gecikmeden başvur."],
      source: GUIDES.anemia,
    });
  }
  const ferritin = lab("ferritin");
  if (ferritin != null && ferritin < 15) {
    add({
      id: "iron", severity: "watch", area: "Kan sayımı",
      title: "Demir depoları düşük",
      detail: `Ferritin ${fmt(ferritin)} ng/mL.`,
      meaning: "Ferritin 15'in altında demir eksikliğini gösterir; anemi gelişmeden önce bile yorgunluk ve egzersiz performansında düşüş yapabilir.",
      actions: ["Kırmızı et, baklagil ve koyu yeşil yapraklıları C vitaminiyle birlikte tüket.", "Takviye ve nedeni araştırmak için hekimine danış."],
      source: GUIDES.ferritin,
    });
  }
  const vd = lab("vitaminD");
  if (vd != null && vd < 20) {
    add({
      id: "vitd", severity: "watch", area: "Vitamin",
      title: "D vitamini düşük",
      detail: `25-OH D vitamini ${fmt(vd, 1)} ng/mL.`,
      meaning: "20 ng/mL altı kemik sağlığı için yetersiz kabul edilir.",
      actions: ["Takviye dozu için hekimine danış.", "Uygun saatlerde güneşlenme ve yağlı balık tüketimi yardımcı olur."],
      source: GUIDES.vitD,
    });
  }
  const tsh = lab("tsh");
  if (tsh != null && (tsh < 0.4 || tsh > 4.0)) {
    add({
      id: "tsh", severity: "consult", area: "Tiroid",
      title: tsh > 4 ? "TSH yüksek" : "TSH düşük",
      detail: `TSH ${fmt(tsh, 2)} mIU/L.`,
      meaning: tsh > 4 ? "Yüksek TSH tiroidin az çalıştığına işaret edebilir; yorgunluk, kilo alma ve düşük nabızla ilişkilidir." : "Düşük TSH tiroidin fazla çalıştığına işaret edebilir; çarpıntı, yüksek nabız ve kilo kaybıyla ilişkilidir.",
      actions: ["Serbest T4 ile birlikte tekrarlatmak için hekime görün."],
      source: GUIDES.tsh,
    });
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

module.exports = { clinicalFindings, GUIDES };
