"use strict";

// Saat ve kan verisinden klinik kılavuzlara dayalı geri bildirimler. Teşhis koymaz; ne
// görüldüğünü, kılavuzun bunu nasıl sınıflandırdığını ve ne yapılması gerektiğini söyler.
// Şiddet: info (bilgi) < watch (izle) < consult (hekime danış) < urgent (acil)
// Her metin Türkçe ve İngilizce yan yana yazılır: L("Türkçe", "English").

const { pick, locale } = require("./i18n");

const GUIDES = {
  brady: ["ACC/AHA/HRS 2018 bradikardi kılavuzu (sinüs bradikardisi: istirahatte <50/dk)", "ACC/AHA/HRS 2018 bradycardia guideline (sinus bradycardia: <50/min at rest)"],
  tachy: ["ESC 2019 SVT kılavuzu (taşikardi: >100/dk); Zhang ve ark., CMAJ 2016", "ESC 2019 SVT guideline (tachycardia: >100/min); Zhang et al., CMAJ 2016"],
  af: ["ACC/AHA/ACCP/HRS 2023 atriyal fibrilasyon kılavuzu (giyilebilir cihaz bulgusu EKG ile doğrulanmalı)", "ACC/AHA/ACCP/HRS 2023 atrial fibrillation guideline (wearable findings must be confirmed by ECG)"],
  bp: ["ESC 2024 tansiyon kılavuzu (yükselmiş: 120-139/70-89, hipertansiyon: ≥140/90; evde ≥135/85)", "ESC 2024 blood pressure guideline (elevated: 120–139/70–89, hypertension: ≥140/90; at home ≥135/85)"],
  bpCrisis: ["ACC/AHA 2017 tansiyon kılavuzu (hipertansif kriz: >180/120)", "ACC/AHA 2017 blood pressure guideline (hypertensive crisis: >180/120)"],
  spo2: ["Pulse oksimetri: normal ≥%95; AASM 2017 uyku apnesi kılavuzu (tanı uyku testiyle konur)", "Pulse oximetry: normal ≥95%; AASM 2017 sleep apnea guideline (diagnosed by a sleep study)"],
  resp: ["Genel erişkin solunum hızı aralığı (12-20/dk)", "General adult respiratory rate range (12–20/min)"],
  sleep: ["AASM/SRS 2015 uzlaşı raporu (erişkinlerde düzenli ≥7 saat)", "AASM/SRS 2015 consensus statement (adults: ≥7 hours regularly)"],
  fitness: ["Kodama ve ark., JAMA 2009 (düşük kondisyon: <7,9 MET ≈ <27,7 ml/kg/dk)", "Kodama et al., JAMA 2009 (low fitness: <7.9 METs ≈ <27.7 ml/kg/min)"],
  steps: ["Paluch ve ark., Lancet Public Health 2022", "Paluch et al., Lancet Public Health 2022"],
  hrv: ["HRV izlemi; kişinin kendi bazal değerine göre yorumlanır", "HRV monitoring; interpreted against your own baseline"],
  ada: ["ADA 2025 Diyabet Bakım Standartları (açlık glukozu 100-125 prediyabet, ≥126 diyabet; HbA1c 5,7-6,4 prediyabet, ≥6,5 diyabet)", "ADA 2025 Standards of Care in Diabetes (fasting glucose 100–125 prediabetes, ≥126 diabetes; HbA1c 5.7–6.4 prediabetes, ≥6.5 diabetes)"],
  lipids: ["AHA/ACC 2018 kolesterol kılavuzu (LDL ≥190 mg/dL ağır hiperkolesterolemi; TG ≥500 mg/dL ağır)", "AHA/ACC 2018 cholesterol guideline (LDL ≥190 mg/dL severe hypercholesterolemia; TG ≥500 mg/dL severe)"],
  crp: ["AHA/CDC 2003 bildirisi (hs-CRP <1 düşük, 1-3 orta, >3 mg/L yüksek kardiyovasküler risk)", "AHA/CDC 2003 statement (hs-CRP <1 low, 1–3 average, >3 mg/L high cardiovascular risk)"],
  anemia: ["DSÖ 2024 anemi eşikleri (erkek <13, kadın <12 g/dL)", "WHO 2024 anemia thresholds (men <13, women <12 g/dL)"],
  ferritin: ["DSÖ 2020 ferritin kılavuzu (sağlıklı erişkinde <15 µg/L demir eksikliği)", "WHO 2020 ferritin guideline (<15 µg/L indicates iron deficiency in healthy adults)"],
  vitD: ["Institute of Medicine 2011 (25-OH D <20 ng/mL yetersiz)", "Institute of Medicine 2011 (25-OH D <20 ng/mL inadequate)"],
  tsh: ["Genel erişkin referans aralığı (TSH 0,4-4,0 mIU/L)", "General adult reference range (TSH 0.4–4.0 mIU/L)"],
};

const SEVERITY_ORDER = { urgent: 0, consult: 1, watch: 2, info: 3 };

/**
 * @param d {
 *   age, sex, rhrAvg, rhrMin (son 30 gündeki en düşük günlük dinlenik nabız), rhrMax,
 *   events: { afib, lowHr, highHr } (son 30 gün), spo2Avg, spo2Min, spo2LowNights,
 *   respAvg, bp: { sbp, dbp, n }, sleepH, vo2, steps, hrvChangePct, labs: { key: { value, date } }
 * }
 * @param lang metinlerin dili (tr | en)
 */
function clinicalFindings(d, lang = "tr") {
  const L = pick(lang);
  const fmt = (v, dg = 0) => Number(v).toLocaleString(locale(lang), { maximumFractionDigits: dg, minimumFractionDigits: dg });
  const pct = (v) => (lang === "en" ? `${v}%` : `%${v}`);
  const guide = (k) => L(...GUIDES[k]);
  const out = [];
  const add = (f) => out.push(f);
  const AREA = {
    rhythm: L("Kalp ritmi", "Heart rhythm"), bp: L("Tansiyon", "Blood pressure"), breath: L("Solunum ve uyku", "Breathing and sleep"),
    fitness: L("Kondisyon", "Fitness"), recovery: L("Toparlanma", "Recovery"), sugar: L("Kan şekeri", "Blood sugar"),
    lipids: L("Kolesterol", "Cholesterol"), inflammation: L("İltihap", "Inflammation"), blood: L("Kan sayımı", "Blood count"),
    vitamin: L("Vitamin", "Vitamins"), thyroid: L("Tiroid", "Thyroid"),
  };

  // --- Kalp ritmi ---
  if (d.events && d.events.afib > 0) {
    add({
      id: "afib", severity: "consult", area: AREA.rhythm,
      title: L("Düzensiz ritim bildirimi", "Irregular rhythm notification"),
      detail: L(`Saatin son 30 günde ${d.events.afib} kez düzensiz kalp ritmi (olası atriyal fibrilasyon) bildirdi.`,
        `Your watch reported an irregular heart rhythm (possible atrial fibrillation) ${d.events.afib} time${d.events.afib === 1 ? "" : "s"} in the last 30 days.`),
      meaning: L("Atriyal fibrilasyon inme riskini artırabilen yaygın bir ritim bozukluğudur. Saatler iyi bir tarama aracıdır ama tanı koymaz; bulgunun 12 derivasyonlu EKG ya da Holter ile doğrulanması gerekir.",
        "Atrial fibrillation is a common rhythm disorder that can raise the risk of stroke. Watches are good screening tools but don't diagnose; the finding needs to be confirmed with a 12-lead ECG or Holter monitor."),
      actions: [
        L("Bir kardiyoloğa ya da aile hekimine görün; saatteki EKG kayıtlarını (varsa) yanında götür.", "See a cardiologist or your doctor; bring any ECG recordings from your watch."),
        L("Çarpıntı, nefes darlığı, baş dönmesi ya da göğüs ağrısı olursa beklemeden acile başvur.", "If you have palpitations, shortness of breath, dizziness or chest pain, go to the emergency room without delay."),
      ],
      source: guide("af"),
    });
  }

  if (d.rhrAvg != null) {
    if (d.rhrAvg < 50 || (d.rhrMin != null && d.rhrMin < 40) || (d.events && d.events.lowHr > 0)) {
      const severe = (d.rhrMin != null && d.rhrMin < 40) || (d.events && d.events.lowHr > 0);
      add({
        id: "bradycardia", severity: severe ? "consult" : "watch", area: AREA.rhythm,
        title: L("Düşük dinlenik nabız (bradikardi)", "Low resting heart rate (bradycardia)"),
        detail: L(
          `30 günlük ortalama dinlenik nabzın ${fmt(d.rhrAvg)}/dk${d.rhrMin != null ? `, en düşük günlük değer ${fmt(d.rhrMin)}/dk` : ""}${d.events && d.events.lowHr ? `; saat ${d.events.lowHr} kez düşük nabız bildirdi` : ""}.`,
          `Your 30-day average resting heart rate is ${fmt(d.rhrAvg)}/min${d.rhrMin != null ? `, lowest daily value ${fmt(d.rhrMin)}/min` : ""}${d.events && d.events.lowHr ? `; your watch reported a low heart rate ${d.events.lowHr} time${d.events.lowHr === 1 ? "" : "s"}` : ""}.`),
        meaning: L("Kılavuz istirahatte 50/dk altını sinüs bradikardisi olarak tanımlar. Düzenli dayanıklılık sporu yapanlarda bu genellikle iyi kondisyonun işaretidir ve zararsızdır. Belirti eşlik ediyorsa ya da nabız sürekli 40'ın altındaysa ileti sistemi sorunlarını dışlamak gerekir.",
          "The guideline defines a resting rate below 50/min as sinus bradycardia. In people who do regular endurance exercise it's usually a sign of good fitness and harmless. If symptoms accompany it, or the rate stays below 40, conduction problems need to be ruled out."),
        actions: [
          L("Baş dönmesi, bayılma ya da bayılacak gibi olma, açıklanamayan yorgunluk, eforla nefes darlığı varsa hekime görün.", "See a doctor if you have dizziness, fainting or near-fainting, unexplained fatigue, or shortness of breath on exertion."),
          L("Nabzı düşüren ilaç kullanıyorsan (beta bloker, kalsiyum kanal blokeri, digoksin) bunu hekiminle konuş.", "If you take medication that lowers heart rate (beta blockers, calcium channel blockers, digoxin), discuss it with your doctor."),
          severe
            ? L("Nabız sürekli 40/dk altında olduğu için belirtin olmasa da bir EKG çektirmen önerilir.", "Because your rate drops below 40/min, an ECG is recommended even without symptoms.")
            : L("Düzenli spor yapıyorsan ve belirtin yoksa izlemen yeterli.", "If you exercise regularly and have no symptoms, monitoring is enough."),
        ],
        source: guide("brady"),
      });
    } else if (d.rhrAvg > 100 || (d.events && d.events.highHr > 0)) {
      add({
        id: "tachycardia", severity: "consult", area: AREA.rhythm,
        title: L("Yüksek dinlenik nabız (taşikardi)", "High resting heart rate (tachycardia)"),
        detail: L(`30 günlük ortalama dinlenik nabzın ${fmt(d.rhrAvg)}/dk${d.events && d.events.highHr ? `; saat ${d.events.highHr} kez istirahatte yüksek nabız bildirdi` : ""}.`,
          `Your 30-day average resting heart rate is ${fmt(d.rhrAvg)}/min${d.events && d.events.highHr ? `; your watch reported a high heart rate at rest ${d.events.highHr} time${d.events.highHr === 1 ? "" : "s"}` : ""}.`),
        meaning: L("İstirahatte 100/dk üzeri taşikardi kabul edilir. Ateş, kansızlık, tiroid fazla çalışması, dehidratasyon, kafein, stres ya da ritim bozuklukları neden olabilir.",
          "A resting rate above 100/min is considered tachycardia. Fever, anemia, an overactive thyroid, dehydration, caffeine, stress or rhythm disorders can cause it."),
        actions: [
          L("Hekime görün; tam kan sayımı ve TSH istenebilir.", "See a doctor; a complete blood count and TSH may be ordered."),
          L("Göğüs ağrısı, bayılma ya da nefes darlığı eşlik ederse acile başvur.", "Go to the emergency room if chest pain, fainting or shortness of breath occur."),
        ],
        source: guide("tachy"),
      });
    } else if (d.rhrAvg >= 80) {
      add({
        id: "rhr-high", severity: "watch", area: AREA.rhythm,
        title: L("Dinlenik nabız ortalamanın üzerinde", "Resting heart rate above average"),
        detail: L(`30 günlük ortalama ${fmt(d.rhrAvg)}/dk.`, `30-day average ${fmt(d.rhrAvg)}/min.`),
        meaning: L("Meta-analizde 80/dk üzerindeki dinlenik nabız, en düşük gruba göre %45 daha yüksek tüm nedenlere bağlı ölüm riskiyle ilişkili bulundu. Düzenli aerobik egzersiz dinlenik nabzı birkaç ayda düşürür.",
          "In a meta-analysis, a resting rate above 80/min was linked to a 45% higher risk of all-cause mortality than the lowest group. Regular aerobic exercise lowers resting heart rate within a few months."),
        actions: [
          L("Haftada en az 150 dakika orta yoğunlukta aerobik egzersiz hedefle.", "Aim for at least 150 minutes of moderate aerobic exercise per week."),
          L("Kafein, alkol, uyku ve stresi gözden geçir.", "Review caffeine, alcohol, sleep and stress."),
        ],
        source: guide("tachy"),
      });
    }
  }

  // --- Tansiyon ---
  if (d.bp && d.bp.n > 0) {
    const { sbp, dbp, n } = d.bp;
    const few = n < 3 ? L(` Yalnızca ${n} ölçüm var; kılavuz tanı için birden fazla günde tekrarlanan ölçüm ister.`, ` There ${n === 1 ? "is only 1 reading" : `are only ${n} readings`}; guidelines require repeated readings on several days for a diagnosis.`) : "";
    const bpText = `${fmt(sbp)}/${fmt(dbp)} mmHg`;
    if (sbp > 180 || dbp > 120) {
      add({
        id: "bp-crisis", severity: "urgent", area: AREA.bp,
        title: L("Çok yüksek tansiyon", "Very high blood pressure"),
        detail: L(`Son ölçümlerinin ortalaması ${bpText}.${few}`, `Your recent readings average ${bpText}.${few}`),
        meaning: L("Bu düzey hipertansif kriz sınırının üzerindedir. Baş ağrısı, göğüs ağrısı, görme bozukluğu, güçsüzlük ya da konuşma bozukluğu organ hasarı belirtisi olabilir.",
          "This is above the hypertensive crisis threshold. Headache, chest pain, vision problems, weakness or difficulty speaking can be signs of organ damage."),
        actions: [
          L("5 dakika dinlenip yeniden ölç.", "Rest for 5 minutes and measure again."),
          L("Yüksek kalırsa ya da yukarıdaki belirtilerden biri varsa hemen 112'yi ara ya da acile başvur.", "If it stays high or you have any of the symptoms above, call emergency services immediately."),
        ],
        source: guide("bpCrisis"),
      });
    } else if (sbp >= 140 || dbp >= 90) {
      add({
        id: "hypertension", severity: "consult", area: AREA.bp,
        title: L("Hipertansiyon aralığında tansiyon", "Blood pressure in the hypertension range"),
        detail: L(`Son 30 günde ${n} ölçümün ortalaması ${bpText}.${few}`, `The average of ${n} reading${n === 1 ? "" : "s"} in the last 30 days is ${bpText}.${few}`),
        meaning: L("ESC 2024'e göre ≥140/90 mmHg hipertansiyondur (evde ölçümde eşik 135/85). Tedavi edilmeyen yüksek tansiyon kalp krizi, inme ve böbrek hastalığı riskini artırır; sistolikteki her 10 mmHg düşüş tüm nedenlere bağlı ölüm riskini yaklaşık %13 azaltır.",
          "Under ESC 2024, ≥140/90 mmHg is hypertension (135/85 for home readings). Untreated high blood pressure raises the risk of heart attack, stroke and kidney disease; every 10 mmHg drop in systolic pressure lowers all-cause mortality by about 13%."),
        actions: [
          L("Bir hekime görün; tanı için ev ya da 24 saatlik ambulatuvar ölçüm istenebilir.", "See a doctor; home or 24-hour ambulatory monitoring may be requested for a diagnosis."),
          L("Ölçümü sabah ve akşam, 5 dakika dinlendikten sonra, kol kalp hizasında yap.", "Measure morning and evening, after 5 minutes of rest, with your arm at heart level."),
          L("Tuzu azalt (günde <5 g), kilo ve alkolü kontrol et, düzenli egzersiz yap.", "Cut salt (<5 g a day), manage weight and alcohol, and exercise regularly."),
        ],
        source: guide("bp"),
      });
    } else if (sbp >= 120 || dbp >= 70) {
      add({
        id: "bp-elevated", severity: "watch", area: AREA.bp,
        title: L("Yükselmiş tansiyon", "Elevated blood pressure"),
        detail: L(`Son 30 günde ${n} ölçümün ortalaması ${bpText}.${few}`, `The average of ${n} reading${n === 1 ? "" : "s"} in the last 30 days is ${bpText}.${few}`),
        meaning: L("ESC 2024 bu aralığı (120-139/70-89) \"yükselmiş tansiyon\" olarak sınıflar. Henüz hipertansiyon değildir ama yaşam tarzı değişikliğiyle düşürülmesi önerilir; yüksek riskli kişilerde ilaç da düşünülebilir.",
          "ESC 2024 classifies this range (120–139/70–89) as \"elevated blood pressure\". It isn't hypertension yet, but lowering it through lifestyle changes is recommended; medication may be considered for high-risk people."),
        actions: [
          L("Tuz, kilo, alkol ve hareket hedeflerine odaklan.", "Focus on salt, weight, alcohol and activity goals."),
          L("Yılda en az bir kez ölçümünü tekrarla; diyabet ya da böbrek hastalığın varsa hekimine danış.", "Recheck at least once a year; talk to your doctor if you have diabetes or kidney disease."),
        ],
        source: guide("bp"),
      });
    }
  }

  // --- Oksijen ve solunum ---
  if (d.spo2Avg != null && (d.spo2Avg < 94 || (d.spo2LowNights || 0) >= 3)) {
    add({
      id: "spo2", severity: "consult", area: AREA.breath,
      title: L("Kan oksijeni düşük seyrediyor", "Blood oxygen running low"),
      detail: L(
        `Ortalama SpO₂ %${fmt(d.spo2Avg)}${d.spo2Min != null ? `, en düşük %${fmt(d.spo2Min)}` : ""}${d.spo2LowNights ? `; ${d.spo2LowNights} gece %90'ın altına indi` : ""}.`,
        `Average SpO₂ ${fmt(d.spo2Avg)}%${d.spo2Min != null ? `, lowest ${fmt(d.spo2Min)}%` : ""}${d.spo2LowNights ? `; it fell below 90% on ${d.spo2LowNights} night${d.spo2LowNights === 1 ? "" : "s"}` : ""}.`),
      meaning: L("Sağlıklı erişkinde SpO₂ genellikle %95 ve üzeridir. Gece tekrarlayan düşüşler uyku apnesine işaret edebilir. Bilekten ölçüm hareket ve dolaşımdan etkilenir, tanı uyku testiyle konur.",
        "In healthy adults SpO₂ is usually 95% or higher. Repeated drops at night can point to sleep apnea. Wrist readings are affected by movement and circulation; the diagnosis is made with a sleep study."),
      actions: [
        L("Horlama, tanıklı nefes durması, sabah baş ağrısı ya da gündüz uykululuğu varsa uyku testi için hekime görün.", "If you snore, someone has seen you stop breathing, or you have morning headaches or daytime sleepiness, see a doctor about a sleep study."),
        L("Dinlenirken %92'nin altında ve nefes darlığıyla birlikteyse acile başvur.", "If it's below 92% at rest with shortness of breath, go to the emergency room."),
      ],
      source: guide("spo2"),
    });
  }
  if (d.respAvg != null && d.respAvg > 20) {
    add({
      id: "resp", severity: "watch", area: AREA.breath,
      title: L("Uykuda solunum hızı yüksek", "High breathing rate during sleep"),
      detail: L(`Uykudaki ortalama solunum hızın ${fmt(d.respAvg, 1)}/dk.`, `Your average breathing rate during sleep is ${fmt(d.respAvg, 1)}/min.`),
      meaning: L("Erişkinde dinlenirken 12-20/dk normaldir. Yükselme enfeksiyon, ateş, astım ya da kalp-akciğer sorunlarında görülebilir.",
        "For adults at rest, 12–20/min is normal. It can rise with infection, fever, asthma or heart and lung problems."),
      actions: [L("Ateş, öksürük ya da nefes darlığı eşlik ediyorsa hekime görün.", "See a doctor if you also have a fever, cough or shortness of breath.")],
      source: guide("resp"),
    });
  }

  // --- Uyku, kondisyon, hareket ---
  if (d.sleepH != null && d.sleepH < 7) {
    add({
      id: "sleep-short", severity: d.sleepH < 6 ? "consult" : "watch", area: AREA.breath,
      title: L("Uyku süresi önerinin altında", "Sleep below the recommendation"),
      detail: L(`Son 30 günde gecede ortalama ${fmt(d.sleepH, 1)} saat uyuyorsun.`, `You've slept an average of ${fmt(d.sleepH, 1)} hours a night over the last 30 days.`),
      meaning: L("Erişkinler için düzenli olarak gecede en az 7 saat önerilir. Kronik kısa uyku kilo artışı, diyabet, yüksek tansiyon, kalp hastalığı ve depresyonla ilişkilidir; meta-analizde kısa uyku ölüm riskini %12 artırdı.",
        "Adults are advised to sleep at least 7 hours a night regularly. Chronic short sleep is linked to weight gain, diabetes, high blood pressure, heart disease and depression; in a meta-analysis short sleep raised mortality risk by 12%."),
      actions: [
        L("Her gün aynı saatte yat ve kalk.", "Go to bed and get up at the same time every day."),
        L("Yatmadan 6 saat önce kafeini, 3 saat önce ağır yemeği bırak.", "Stop caffeine 6 hours and heavy meals 3 hours before bed."),
        d.sleepH < 6
          ? L("Yeterli fırsata rağmen uyuyamıyorsan uykusuzluk için hekime danış.", "If you can't sleep despite having the chance, talk to a doctor about insomnia.")
          : L("Hafta sonu telafisi yerine her gece 30 dakika erken yatmayı dene.", "Instead of catching up at weekends, try going to bed 30 minutes earlier every night."),
      ],
      source: guide("sleep"),
    });
  }
  if (d.vo2 != null && d.vo2 < 27.7) {
    add({
      id: "fitness-low", severity: "watch", area: AREA.fitness,
      title: L("Kardiyorespiratuvar kondisyon düşük", "Low cardiorespiratory fitness"),
      detail: L(`VO₂ maks tahminin ${fmt(d.vo2, 1)} ml/kg/dk (≈${fmt(d.vo2 / 3.5, 1)} MET).`, `Your estimated VO₂ max is ${fmt(d.vo2, 1)} ml/kg/min (≈${fmt(d.vo2 / 3.5, 1)} METs).`),
      meaning: L("Meta-analizde 7,9 MET altı düşük kondisyon grubuydu ve kondisyondaki her 1 MET artış ölüm riskinde %13 azalmayla ilişkiliydi. Kondisyon en hızlı iyileşen risk faktörlerinden biridir.",
        "In a meta-analysis, below 7.9 METs was the low-fitness group, and each 1-MET gain in fitness was linked to a 13% lower mortality risk. Fitness is one of the fastest-improving risk factors."),
      actions: [
        L("Haftada 3 gün, 30-45 dakika tempolu yürüyüş, bisiklet ya da yüzme ile başla.", "Start with 30–45 minutes of brisk walking, cycling or swimming 3 days a week."),
        L("Kalp hastalığın ya da göğüs ağrın varsa egzersize başlamadan önce hekimine danış.", "If you have heart disease or chest pain, talk to your doctor before starting to exercise."),
      ],
      source: guide("fitness"),
    });
  }
  if (d.steps != null && d.steps < 5000) {
    add({
      id: "steps-low", severity: "watch", area: AREA.fitness,
      title: L("Günlük hareket az", "Low daily activity"),
      detail: L(`Günde ortalama ${fmt(d.steps)} adım atıyorsun.`, `You take an average of ${fmt(d.steps)} steps a day.`),
      meaning: L("Günlük adım arttıkça ölüm riski azalıyor; fayda 60 yaş altında 8.000-10.000, 60 yaş üstünde 6.000-8.000 adımda düzleşiyor. En düşük grup (ortanca ~3.500 adım) en yüksek riske sahipti.",
        "Mortality risk falls as daily steps rise; the benefit levels off at 8,000–10,000 steps under age 60 and 6,000–8,000 over 60. The lowest group (median ~3,500 steps) had the highest risk."),
      actions: [
        L("Her hafta günlük ortalamana 1.000 adım ekle.", "Add 1,000 steps to your daily average each week."),
        L("Telefon görüşmelerini ve kısa mesafeleri yürüyerek yap.", "Walk during phone calls and for short trips."),
      ],
      source: guide("steps"),
    });
  }
  if (d.hrvChangePct != null && d.hrvChangePct <= -20) {
    add({
      id: "hrv-drop", severity: "info", area: AREA.recovery,
      title: L("HRV belirgin düştü", "HRV has dropped noticeably"),
      detail: L(`Son 7 günlük HRV ortalaman önceki 30 güne göre %${fmt(Math.abs(d.hrvChangePct))} düşük.`, `Your 7-day average HRV is ${fmt(Math.abs(d.hrvChangePct))}% lower than the previous 30 days.`),
      meaning: L("HRV'deki ani düşüş yetersiz toparlanma, yoğun antrenman, hastalık başlangıcı, alkol ya da stresle ilişkili olabilir.",
        "A sudden drop in HRV can be linked to poor recovery, hard training, the start of an illness, alcohol or stress."),
      actions: [
        L("Birkaç gün yoğun antrenmanı hafiflet, uykuya öncelik ver.", "Ease off hard training for a few days and prioritize sleep."),
        L("Ateş ya da hastalık belirtisi varsa dinlen.", "Rest if you have a fever or signs of illness."),
      ],
      source: guide("hrv"),
    });
  }

  // --- Kan testleri ---
  const labs = d.labs || {};
  const lab = (k) => (labs[k] ? labs[k].value : null);
  const glu = lab("glucose") != null ? lab("glucose") * 18.016 : null; // mg/dL
  const a1c = lab("hba1c");
  const sugarDetail = () => [
    glu != null && L(`Açlık glukozu ${fmt(glu)} mg/dL`, `Fasting glucose ${fmt(glu)} mg/dL`),
    a1c != null && `HbA1c ${pct(fmt(a1c, 1))}`,
  ].filter(Boolean).join(", ") + ".";
  if ((glu != null && glu >= 126) || (a1c != null && a1c >= 6.5)) {
    add({
      id: "diabetes", severity: "consult", area: AREA.sugar,
      title: L("Diyabet aralığında kan şekeri", "Blood sugar in the diabetes range"),
      detail: sugarDetail(),
      meaning: L("ADA'ya göre açlık glukozu ≥126 mg/dL ya da HbA1c ≥%6,5 diyabet aralığıdır. Tanı için (belirgin belirti yoksa) testin tekrarlanması gerekir.",
        "Per the ADA, fasting glucose ≥126 mg/dL or HbA1c ≥6.5% is in the diabetes range. Without clear symptoms, the test must be repeated to confirm a diagnosis."),
      actions: [
        L("Bir dahiliye ya da endokrinoloji hekimine görün.", "See an internist or endocrinologist."),
        L("Diyetisyenle karbonhidrat kalitesi ve öğün düzeni üzerine çalış.", "Work with a dietitian on carbohydrate quality and meal timing."),
      ],
      source: guide("ada"),
    });
  } else if ((glu != null && glu >= 100) || (a1c != null && a1c >= 5.7)) {
    add({
      id: "prediabetes", severity: "watch", area: AREA.sugar,
      title: L("Prediyabet aralığında kan şekeri", "Blood sugar in the prediabetes range"),
      detail: sugarDetail(),
      meaning: L("Prediyabet, diyabet riskini belirgin artırır ama geri döndürülebilir: %5-7 kilo kaybı ve haftada 150 dakika egzersiz diyabete geçişi yaklaşık yarıya indirir (DPP çalışması).",
        "Prediabetes clearly raises diabetes risk but is reversible: losing 5–7% of body weight and exercising 150 minutes a week roughly halves progression to diabetes (the DPP study)."),
      actions: [
        L("Rafine karbonhidrat ve şekerli içecekleri azalt, lifli besinleri artır.", "Cut refined carbs and sugary drinks; eat more fiber."),
        L("Yılda bir kez açlık glukozu ve HbA1c'yi tekrarlat.", "Recheck fasting glucose and HbA1c once a year."),
      ],
      source: guide("ada"),
    });
  }
  const ldl = lab("ldl");
  const tg = lab("triglycerides");
  const lipidDetail = () => [ldl != null && `LDL ${fmt(ldl)} mg/dL`, tg != null && L(`trigliserid ${fmt(tg)} mg/dL`, `triglycerides ${fmt(tg)} mg/dL`)].filter(Boolean).join(", ") + ".";
  if ((ldl != null && ldl >= 190) || (tg != null && tg >= 500)) {
    add({
      id: "lipids-severe", severity: "consult", area: AREA.lipids,
      title: L("Belirgin yüksek kolesterol/trigliserid", "Markedly high cholesterol/triglycerides"),
      detail: lipidDetail(),
      meaning: L("LDL ≥190 mg/dL ağır hiperkolesterolemidir ve genellikle yaşam tarzı değişikliğine ek olarak ilaç gerektirir; ailesel hiperkolesterolemi açısından değerlendirilmelidir. Trigliserid ≥500 mg/dL pankreatit riski taşır.",
        "LDL ≥190 mg/dL is severe hypercholesterolemia and usually needs medication alongside lifestyle changes; familial hypercholesterolemia should be considered. Triglycerides ≥500 mg/dL carry a risk of pancreatitis."),
      actions: [
        L("Bir hekime görün; ailende erken kalp hastalığı varsa belirt.", "See a doctor; mention any early heart disease in your family."),
        L("Doymuş yağ ve şekeri azalt, alkolü bırak.", "Cut saturated fat and sugar, and stop alcohol."),
      ],
      source: guide("lipids"),
    });
  } else if ((ldl != null && ldl >= 160) || (tg != null && tg >= 150)) {
    add({
      id: "lipids", severity: "watch", area: AREA.lipids,
      title: L("Kolesterol/trigliserid yüksek", "High cholesterol/triglycerides"),
      detail: lipidDetail(),
      meaning: L("Hedef değerler kişinin toplam kardiyovasküler riskine göre belirlenir. Yaşam tarzı değişiklikleri LDL'yi %10-20, trigliseridi daha fazla düşürebilir.",
        "Targets depend on your overall cardiovascular risk. Lifestyle changes can lower LDL by 10–20% and triglycerides even more."),
      actions: [
        L("Kişisel risk hesabı ve hedef için hekimine danış.", "Ask your doctor for a personal risk assessment and targets."),
        L("Diyetisyenle Akdeniz tipi beslenme planı yap.", "Make a Mediterranean-style eating plan with a dietitian."),
      ],
      source: guide("lipids"),
    });
  }
  const crp = lab("crp");
  if (crp != null && crp > 10) {
    add({
      id: "crp-high", severity: "consult", area: AREA.inflammation,
      title: L("CRP belirgin yüksek", "Markedly high CRP"),
      detail: `CRP ${fmt(crp, 1)} mg/L.`,
      meaning: L("10 mg/L üzeri CRP genellikle aktif bir enfeksiyon ya da iltihabi hastalığı gösterir; kardiyovasküler risk değerlendirmesi için uygun değildir. PhenoAge'i de geçici olarak yükseltebilir.",
        "CRP above 10 mg/L usually indicates an active infection or inflammatory condition and isn't suitable for cardiovascular risk assessment. It can also temporarily raise PhenoAge."),
      actions: [
        L("Hastaysan iyileştikten 2-3 hafta sonra tekrarlat.", "If you're ill, retest 2–3 weeks after recovering."),
        L("Açıklanamayan yükseklikte hekime görün.", "See a doctor if it's high without a clear reason."),
      ],
      source: guide("crp"),
    });
  } else if (crp != null && crp > 3) {
    add({
      id: "crp", severity: "watch", area: AREA.inflammation,
      title: L("hs-CRP yüksek risk aralığında", "hs-CRP in the high-risk range"),
      detail: `CRP ${fmt(crp, 1)} mg/L.`,
      meaning: L("3 mg/L üzeri hs-CRP yüksek kardiyovasküler risk grubuyla ilişkilidir. Fazla kilo, sigara, hareketsizlik ve kötü uyku düzeyini artırır.",
        "hs-CRP above 3 mg/L is linked to the high cardiovascular risk group. Excess weight, smoking, inactivity and poor sleep raise it."),
      actions: [
        L("İki hafta arayla tekrarlanan ölçümlerin ortalaması daha güvenilirdir.", "The average of two tests two weeks apart is more reliable."),
        L("Kilo, egzersiz ve beslenme düzenlemesi CRP'yi düşürür.", "Weight, exercise and diet changes lower CRP."),
      ],
      source: guide("crp"),
    });
  }
  const hb = lab("hemoglobin");
  if (hb != null && hb < (d.sex === "f" ? 12 : 13)) {
    add({
      id: "anemia", severity: "consult", area: AREA.blood,
      title: L("Hemoglobin düşük (anemi)", "Low hemoglobin (anemia)"),
      detail: L(`Hemoglobin ${fmt(hb, 1)} g/dL.`, `Hemoglobin ${fmt(hb, 1)} g/dL.`),
      meaning: L("DSÖ eşiğinin altındaki hemoglobin anemidir. En sık neden demir eksikliğidir ama B12/folat eksikliği, kan kaybı ve kronik hastalıklar da araştırılmalıdır. Anemi yorgunluk, çarpıntı ve düşük kondisyona yol açar.",
        "Hemoglobin below the WHO threshold is anemia. Iron deficiency is the most common cause, but B12/folate deficiency, blood loss and chronic disease should also be checked. Anemia causes fatigue, palpitations and low fitness."),
      actions: [
        L("Hekime görün; ferritin, B12 ve folat istenebilir.", "See a doctor; ferritin, B12 and folate may be ordered."),
        L("Siyah dışkı ya da belirgin kan kaybı varsa gecikmeden başvur.", "Seek care promptly if you have black stools or noticeable blood loss."),
      ],
      source: guide("anemia"),
    });
  }
  const ferritin = lab("ferritin");
  if (ferritin != null && ferritin < 15) {
    add({
      id: "iron", severity: "watch", area: AREA.blood,
      title: L("Demir depoları düşük", "Low iron stores"),
      detail: `Ferritin ${fmt(ferritin)} ng/mL.`,
      meaning: L("Ferritin 15'in altında demir eksikliğini gösterir; anemi gelişmeden önce bile yorgunluk ve egzersiz performansında düşüş yapabilir.",
        "Ferritin below 15 indicates iron deficiency; it can cause fatigue and lower exercise performance even before anemia develops."),
      actions: [
        L("Kırmızı et, baklagil ve koyu yeşil yapraklıları C vitaminiyle birlikte tüket.", "Eat red meat, legumes and dark leafy greens together with vitamin C."),
        L("Takviye ve nedeni araştırmak için hekimine danış.", "Ask your doctor about supplements and finding the cause."),
      ],
      source: guide("ferritin"),
    });
  }
  const vd = lab("vitaminD");
  if (vd != null && vd < 20) {
    add({
      id: "vitd", severity: "watch", area: AREA.vitamin,
      title: L("D vitamini düşük", "Low vitamin D"),
      detail: L(`25-OH D vitamini ${fmt(vd, 1)} ng/mL.`, `25-OH vitamin D ${fmt(vd, 1)} ng/mL.`),
      meaning: L("20 ng/mL altı kemik sağlığı için yetersiz kabul edilir.", "Below 20 ng/mL is considered inadequate for bone health."),
      actions: [
        L("Takviye dozu için hekimine danış.", "Ask your doctor about a supplement dose."),
        L("Uygun saatlerde güneşlenme ve yağlı balık tüketimi yardımcı olur.", "Sensible sun exposure and oily fish help."),
      ],
      source: guide("vitD"),
    });
  }
  const tsh = lab("tsh");
  if (tsh != null && (tsh < 0.4 || tsh > 4.0)) {
    add({
      id: "tsh", severity: "consult", area: AREA.thyroid,
      title: tsh > 4 ? L("TSH yüksek", "High TSH") : L("TSH düşük", "Low TSH"),
      detail: `TSH ${fmt(tsh, 2)} mIU/L.`,
      meaning: tsh > 4
        ? L("Yüksek TSH tiroidin az çalıştığına işaret edebilir; yorgunluk, kilo alma ve düşük nabızla ilişkilidir.", "High TSH can indicate an underactive thyroid; it's linked to fatigue, weight gain and a low heart rate.")
        : L("Düşük TSH tiroidin fazla çalıştığına işaret edebilir; çarpıntı, yüksek nabız ve kilo kaybıyla ilişkilidir.", "Low TSH can indicate an overactive thyroid; it's linked to palpitations, a high heart rate and weight loss."),
      actions: [L("Serbest T4 ile birlikte tekrarlatmak için hekime görün.", "See a doctor to retest together with free T4.")],
      source: guide("tsh"),
    });
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

module.exports = { clinicalFindings, GUIDES };
