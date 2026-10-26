"use strict";

// Biyolojik yaş hesapları. Her katsayı yayımlanmış ve hakemli bir kaynağa dayanır;
// kaynaklar SOURCES içinde, kullanıcıya gösterilen metinlerle birlikte tutulur.
//
// 1) PhenoAge (kan): Levine ME ve ark., "An epigenetic biomarker of aging for lifespan and
//    healthspan", Aging 2018;10(4):573-591. 9 kan değeri + takvim yaşından 10 yıllık ölüm
//    riski, ardından aynı riske sahip ortalama kişinin yaşı.
// 2) Yaşam tarzı yaşı (saat): meta-analizlerdeki tüm nedenlere bağlı ölüm risk oranları
//    Gompertz yasasıyla yaş eşdeğerine çevrilir: yıl = ln(RR) / 0,090165
//    (0,090165, PhenoAge'in kendi Gompertz hız sabitidir).

const { pick, locale } = require("./i18n");

const GOMPERTZ_RATE = 0.090165;

const SOURCES = {
  phenoage: { short: "Levine ve ark., Aging 2018", title: "An epigenetic biomarker of aging for lifespan and healthspan (PhenoAge)", doi: "10.18632/aging.101414" },
  kodama: { short: "Kodama ve ark., JAMA 2009", title: "Cardiorespiratory fitness as a quantitative predictor of all-cause mortality: a meta-analysis", doi: "10.1001/jama.2009.681" },
  friend: { short: "Kaminsky ve ark., Mayo Clin Proc 2015 (FRIEND)", title: "Reference standards for cardiorespiratory fitness measured with cardiopulmonary exercise testing", doi: "10.1016/j.mayocp.2015.07.026" },
  zhang: { short: "Zhang ve ark., CMAJ 2016", title: "Resting heart rate and all-cause and cardiovascular mortality in the general population: a meta-analysis", doi: "10.1503/cmaj.150535" },
  paluch: { short: "Paluch ve ark., Lancet Public Health 2022", title: "Daily steps and all-cause mortality: a meta-analysis of 15 international cohorts", doi: "10.1016/S2468-2667(21)00302-9" },
  cappuccio: { short: "Cappuccio ve ark., Sleep 2010", title: "Sleep duration and all-cause mortality: a systematic review and meta-analysis of prospective studies", doi: "10.1093/sleep/33.5.585" },
  ettehad: { short: "Ettehad ve ark., Lancet 2016", title: "Blood pressure lowering for prevention of cardiovascular disease and death: a systematic review and meta-analysis", doi: "10.1016/S0140-6736(15)01225-8" },
};

/** Kaynak kısa adı: Türkçede "ve ark.", İngilizcede "et al." */
const citeAs = (short, lang) => (lang === "en" ? short.replace(" ve ark.", " et al.") : short);
const localizedSources = (lang) => Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, { ...v, short: citeAs(v.short, lang) }]));

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

const yearsFromRR = (rr) => Math.log(rr) / GOMPERTZ_RATE;

// --- PhenoAge --------------------------------------------------------------------------------

const PHENO_KEYS = ["albumin", "creatinine", "glucose", "crp", "lymphocytePct", "mcv", "rdw", "alp", "wbc"];

/**
 * @param labs kanonik birimlerde: albumin g/L, creatinine µmol/L, glucose mmol/L, crp mg/L,
 *             lymphocytePct %, mcv fL, rdw %, alp U/L, wbc 10^3/µL
 */
function phenoAge(labs, age) {
  const missing = PHENO_KEYS.filter((k) => labs[k] == null || !Number.isFinite(labs[k]));
  if (missing.length) return { value: null, missing };
  // Formül CRP'yi mg/dL cinsinden ve logaritmik kullanır; 0'ın logaritması alınamadığı için alt sınır
  const crpMgDl = Math.max(labs.crp / 10, 0.01);
  const xb = -19.907
    - 0.0336 * labs.albumin
    + 0.0095 * labs.creatinine
    + 0.1953 * labs.glucose
    + 0.0954 * Math.log(crpMgDl)
    - 0.0120 * labs.lymphocytePct
    + 0.0268 * labs.mcv
    + 0.3306 * labs.rdw
    + 0.00188 * labs.alp
    + 0.0554 * labs.wbc
    + 0.0804 * age;
  const gamma = 0.0076927;
  const mortality = 1 - Math.exp((-Math.exp(xb) * (Math.exp(120 * gamma) - 1)) / gamma);
  const value = 141.50225 + Math.log(-0.00553 * Math.log(1 - mortality)) / GOMPERTZ_RATE;
  return { value: round(value), mortality10y: round(mortality * 100, 2), missing: [] };
}

// --- Yaşam tarzı yaşı (saat verisi) -------------------------------------------------------------

// FRIEND 2015 koşu bandı VO2maks 50. yüzdelikleri (ml/kg/dk), on yıllık dilimlerin ortası
const FRIEND_P50 = {
  m: [[25, 48.0], [35, 42.4], [45, 37.8], [55, 32.6], [65, 28.2], [75, 24.4]],
  f: [[25, 37.6], [35, 30.2], [45, 26.7], [55, 23.4], [65, 20.0], [75, 18.3]],
};

function interp(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

const vo2Median = (age, sex) => round(interp(FRIEND_P50[sex === "f" ? "f" : "m"], age));

// Paluch 2022: çeyreklerin medyan adımları ve Q1'e göre HR'ler (Q3 = referans olarak yeniden ölçeklenir)
const STEP_CURVE = [[3553, 1], [5801, 0.60], [7842, 0.55], [10901, 0.47]];

function stepsRR(steps, age) {
  // 60 yaş ve üzerinde fayda 6000-8000 adımda, altında 8000-10000 adımda düzleşir
  const capped = Math.min(steps, age >= 60 ? 8000 : 10901);
  const s = clamp(capped, STEP_CURVE[0][0], STEP_CURVE[STEP_CURVE.length - 1][0]);
  // HR'ler arasında logaritmik ölçekte doğrusal ara değer
  const logHr = interp(STEP_CURVE.map(([x, y]) => [x, Math.log(y)]), s);
  return Math.exp(logHr) / 0.55;
}

function sleepRR(hours) {
  // Cappuccio 2010: kısa uyku RR 1,12, uzun uyku RR 1,30; referans 7-8 saat
  if (hours < 6) return 1.12;
  if (hours < 7) return Math.exp(Math.log(1.12) * (7 - hours));
  if (hours <= 8) return 1;
  if (hours < 9) return Math.exp(Math.log(1.30) * (hours - 8));
  return 1.30;
}

/**
 * Saat verisinden yaşam tarzı yaşı. Faktörler bağımsız kabul edilip toplanır (bilinen bir
 * sınırlılık); toplam ±12 yılla sınırlanır.
 * @param m { vo2, rhr, steps, sleepH, sbp }
 */
function lifestyleAge(m, age, sex, lang = "tr") {
  const L = pick(lang);
  const tr = (v, d = 1) => Number(v).toLocaleString(locale(lang), { maximumFractionDigits: d });
  const factors = [];
  const add = (key, label, rr, detail, source) => {
    factors.push({ key, label, years: round(yearsFromRR(rr)), rr: round(rr, 3), detail, source: citeAs(SOURCES[source].short, lang) });
  };
  if (m.vo2 != null) {
    const median = vo2Median(age, sex);
    const mets = (m.vo2 - median) / 3.5;
    add("vo2", L("Kondisyon (VO₂ maks)", "Fitness (VO₂ max)"), 0.87 ** mets,
      L(`${tr(m.vo2)} ml/kg/dk; yaşın ve cinsiyetin için ortanca ${tr(median)} (FRIEND). Fark ${tr(mets)} MET.`,
        `${tr(m.vo2)} ml/kg/min; the median for your age and sex is ${tr(median)} (FRIEND). Difference ${tr(mets)} METs.`), "kodama");
  }
  if (m.rhr != null) {
    const rhr = clamp(m.rhr, 45, 110);
    add("rhr", L("Dinlenik nabız", "Resting heart rate"), 1.09 ** ((rhr - 60) / 10),
      L(`${Math.round(m.rhr)} bpm; referans 60 bpm, her 10 atım riski 1,09 kat değiştirir.`, `${Math.round(m.rhr)} bpm; reference 60 bpm, each 10 beats changes risk 1.09-fold.`), "zhang");
  }
  if (m.steps != null) {
    add("steps", L("Günlük adım", "Daily steps"), stepsRR(m.steps, age),
      L(`Günde ortalama ${tr(Math.round(m.steps), 0)} adım; referans ~7.800 adım.`, `An average of ${tr(Math.round(m.steps), 0)} steps a day; reference ~7,800 steps.`), "paluch");
  }
  if (m.sleepH != null) {
    add("sleep", L("Uyku süresi", "Sleep duration"), sleepRR(m.sleepH),
      L(`Gecede ortalama ${tr(m.sleepH)} saat; referans 7-8 saat.`, `An average of ${tr(m.sleepH)} hours a night; reference 7–8 hours.`), "cappuccio");
  }
  if (m.sbp != null) {
    add("sbp", L("Sistolik tansiyon", "Systolic blood pressure"), m.sbp > 120 ? (1 / 0.87) ** ((m.sbp - 120) / 10) : 1,
      L(`Ortalama ${Math.round(m.sbp)} mmHg; referans 120 mmHg, her 10 mmHg riski yaklaşık %15 artırır.`, `Average ${Math.round(m.sbp)} mmHg; reference 120 mmHg, each 10 mmHg raises risk by about 15%.`), "ettehad");
  }
  const total = clamp(factors.reduce((a, f) => a + f.years, 0), -12, 12);
  return { value: factors.length ? round(clamp(age + total, 18, age + 15)) : null, factors };
}

/**
 * Gösterilecek biyolojik yaş: son 12 ayda tam kan paneli varsa PhenoAge, yoksa yaşam tarzı yaşı.
 */
function biologicalAge({ age, sex, metrics, labs, labsDate, lang = "tr" }) {
  const L = pick(lang);
  const pheno = labs ? phenoAge(labs, age) : { value: null, missing: PHENO_KEYS };
  const life = lifestyleAge(metrics, age, sex, lang);
  const primary = pheno.value != null ? "phenoage" : "lifestyle";
  const value = primary === "phenoage" ? pheno.value : life.value ?? age;
  return {
    value,
    delta: round(value - age),
    method: primary,
    methodLabel: primary === "phenoage" ? L("Kan biyolojik yaşı (PhenoAge)", "Blood biological age (PhenoAge)") : L("Saat verisiyle tahmin", "Estimate from watch data"),
    factors: life.factors,
    phenoAge: pheno.value != null ? { value: pheno.value, delta: round(pheno.value - age), mortality10y: pheno.mortality10y, date: labsDate } : null,
    phenoMissing: pheno.missing,
    lifestyle: life.value != null ? { value: life.value, delta: round(life.value - age) } : null,
  };
}

module.exports = { citeAs, localizedSources, phenoAge, lifestyleAge, biologicalAge, vo2Median, stepsRR, sleepRR, PHENO_KEYS, SOURCES, GOMPERTZ_RATE };
