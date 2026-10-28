"use strict";

// Ask Biyokart (Pro): kullanıcının kendi verilerini açıklayan asistan. "HRV nedir, benimki
// ne anlama geliyor?", "VO₂ maksım iyi mi?", "uykumu değerlendir" gibi soruları yanıtlar.
// Tanımlar kaynaklı sözlükten (glossary.js), sayılar kullanıcının kendi verisinden gelir;
// uyku değerlendirmesinin ölçüleri sunucuda hesaplanır, ajan bunları yorumlar.

const { UserError } = require("./ingest");
const { ChatAgent } = require("./agent");
const { GLOSSARY, GLOSSARY_KEYS, glossaryEntry } = require("./glossary");
const { sleepQuality } = require("./energy");

const DAILY_LIMIT = Number(process.env.ASK_DAILY_LIMIT || 60);
const HISTORY_METRICS = ["rhr", "hrv", "vo2", "steps", "sleep", "spo2", "resp", "sbp", "dbp"];

const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const sd = (a) => { const m = mean(a); const v = a.filter((x) => x != null); return v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) : null; };
const median = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
const clock = (min) => (min == null ? null : `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(Math.round(((min % 60) + 60) % 60)).padStart(2, "0")}`);
const dayValue = (d, metric) => (metric === "sleep" ? (d.sleep?.total ? d.sleep.total / 60 : null) : d[metric] ?? null);

/** Bir ölçümün günlük değerleri ve özet istatistikleri */
function metricHistory(days, metric, n = 30) {
  if (!HISTORY_METRICS.includes(metric)) throw new UserError("Bilinmeyen ölçüm: {name}", { name: metric });
  const recent = days.slice(-Math.min(180, Math.max(7, n)));
  const values = recent.map((d) => ({ date: d.date, value: round(dayValue(d, metric), metric === "steps" ? 0 : 1) })).filter((v) => v.value != null);
  if (!values.length) return { metric, empty: true, message: "Bu dönemde bu ölçüm için veri yok." };
  const nums = values.map((v) => v.value);
  const half = Math.floor(nums.length / 2);
  return {
    metric,
    unit: { rhr: "bpm", hrv: "ms", vo2: "ml/kg/dk", steps: "adım", sleep: "saat", spo2: "%", resp: "nefes/dk", sbp: "mmHg", dbp: "mmHg" }[metric],
    days: values.length,
    mean: round(mean(nums)),
    median: round(median(nums)),
    min: Math.min(...nums),
    max: Math.max(...nums),
    firstHalfMean: half ? round(mean(nums.slice(0, half))) : null,
    secondHalfMean: half ? round(mean(nums.slice(half))) : null,
    values: values.length > 60 ? values.filter((_, i) => i % Math.ceil(values.length / 60) === 0) : values,
  };
}

/**
 * Uyku değerlendirmesi için ölçüler. Hedefler kılavuzlardan: süre ≥7 saat (AASM/SRS 2015),
 * verimlilik ≥%85, derin %13-23 ve REM %20-25 (Ohayon 2004), düzen için yatış/uyanış oynaması.
 */
function sleepEvaluation(days, nights = 14) {
  const withSleep = days.filter((d) => d.sleep && d.sleep.total);
  const recent = withSleep.slice(-Math.min(60, Math.max(3, nights)));
  if (!recent.length) return { empty: true, message: "Uyku verisi bulunamadı. Saatini uykuda takman ve uyku izlemeyi açman gerekiyor." };
  const rows = recent.map((d) => {
    const idx = days.indexOf(d);
    const window = days.slice(Math.max(0, idx - 30), idx);
    const base = { rhr: median(window.map((x) => x.rhr)), hrv: median(window.map((x) => x.hrv)) };
    const s = d.sleep;
    const q = sleepQuality(d, base);
    return {
      date: d.date,
      weekday: new Date(`${d.date}T12:00:00Z`).toLocaleDateString("tr-TR", { weekday: "long" }),
      hours: round(s.total / 60, 2),
      efficiencyPct: s.awake != null ? round((s.total / (s.total + s.awake)) * 100, 0) : null,
      awakeMin: s.awake != null ? round(s.awake, 0) : null,
      deepPct: s.staged ? round((s.deep / s.total) * 100, 0) : null,
      remPct: s.staged ? round((s.rem / s.total) * 100, 0) : null,
      bedtime: clock(s.bed),
      wakeTime: clock(s.wake),
      bedMin: s.bed ?? null,
      wakeMin: s.wake ?? null,
      hrv: round(d.hrv, 0),
      rhr: round(d.rhr, 0),
      hrvVsBaselinePct: d.hrv != null && base.hrv ? round((d.hrv / base.hrv - 1) * 100, 0) : null,
      qualityScore: q ? round(q.score * 100, 0) : null,
    };
  });
  const isWeekend = (r) => [0, 6].includes(new Date(`${r.date}T12:00:00Z`).getUTCDay());
  const midpoint = (r) => (r.bedMin != null && r.wakeMin != null ? (r.bedMin + r.wakeMin) / 2 : null);
  const weekdayMid = mean(rows.filter((r) => !isWeekend(r)).map(midpoint));
  const weekendMid = mean(rows.filter(isWeekend).map(midpoint));
  const summary = {
    nights: rows.length,
    avgHours: round(mean(rows.map((r) => r.hours)), 2),
    nightsUnder7h: rows.filter((r) => r.hours < 7).length,
    nightsUnder6h: rows.filter((r) => r.hours < 6).length,
    avgEfficiencyPct: round(mean(rows.map((r) => r.efficiencyPct)), 0),
    avgDeepPct: round(mean(rows.map((r) => r.deepPct)), 0),
    avgRemPct: round(mean(rows.map((r) => r.remPct)), 0),
    bedtimeVariabilityMin: round(sd(rows.map((r) => r.bedMin)), 0),
    wakeTimeVariabilityMin: round(sd(rows.map((r) => r.wakeMin)), 0),
    avgBedtime: clock(mean(rows.map((r) => r.bedMin))),
    avgWakeTime: clock(mean(rows.map((r) => r.wakeMin))),
    socialJetlagMin: weekdayMid != null && weekendMid != null ? round(Math.abs(weekendMid - weekdayMid), 0) : null,
    avgQualityScore: round(mean(rows.map((r) => r.qualityScore)), 0),
  };
  const regularity = Math.max(summary.bedtimeVariabilityMin ?? 0, summary.wakeTimeVariabilityMin ?? 0);
  const assessment = {
    duration: summary.avgHours >= 7 ? "hedefte" : summary.avgHours >= 6 ? "biraz kısa" : "kısa",
    efficiency: summary.avgEfficiencyPct == null ? "bilinmiyor" : summary.avgEfficiencyPct >= 85 ? "iyi" : summary.avgEfficiencyPct >= 75 ? "orta" : "düşük",
    regularity: regularity === 0 && summary.bedtimeVariabilityMin == null ? "bilinmiyor" : regularity < 30 ? "düzenli" : regularity <= 60 ? "orta" : "düzensiz",
    deepSleep: summary.avgDeepPct == null ? "bilinmiyor" : summary.avgDeepPct < 13 ? "düşük" : summary.avgDeepPct > 23 ? "yüksek" : "olağan",
    remSleep: summary.avgRemPct == null ? "bilinmiyor" : summary.avgRemPct < 20 ? "düşük" : summary.avgRemPct > 25 ? "yüksek" : "olağan",
  };
  return {
    targets: {
      durationHours: "≥7 (AASM/SRS 2015)", efficiencyPct: "≥85", deepPct: "13-23 (Ohayon 2004)", remPct: "20-25 (Ohayon 2004)",
      regularityMin: "<30 düzenli, 30-60 orta, >60 düzensiz (Windred 2024)",
      note: "Saatlerin evre ayrımı polisomnografiye göre hata içerir (Chinoy 2021); evrelerde haftalık ortalamaya bak.",
    },
    summary,
    assessment,
    nights: rows.map(({ bedMin, wakeMin, ...r }) => r),
  };
}

const SYSTEM_PROMPT = `Sen Ask Biyokart'sın: Biyokart kullanıcılarının kendi sağlık verilerini anlamalarına yardım eden asistan. Kullanıcı akıllı saatinden (Apple Watch, Galaxy Watch, Garmin…) gelen verileri ve kan tahlillerini Biyokart'a aktarır. Sen bu verilerin ne anlama geldiğini, o kişinin kendi değerleriyle açıklarsın. Türkçe, sade ve sıcak konuş; tıbbi terimleri günlük dille açıkla.

Nasıl çalışırsın:
- Bir kavram sorulduğunda (HRV, VO2 maks, kardiyo fitness, dinlenik nabız, SpO2, uyku evreleri, uyku düzeni, biyolojik yaş, enerji bankası…) önce explain_metric aracını çağır. Tanımı oradan al, uydurma. Ardından kişinin kendi değerini, kişisel ortalamasını ve eğilimini get_metric_history ile ekle. Genel tanım + "senin değerin ne diyor" + "neyi iyileştirebilirsin" sırasını izle.
- Sayı verirken birimini ve hangi dönemin ortalaması olduğunu söyle. Kişinin kendi geçmişiyle karşılaştır; HRV gibi kişiye özel ölçülerde başkalarıyla kıyaslama yapma.
- Uyku değerlendirmesi istendiğinde evaluate_sleep aracını çağır ve şu başlıklarla değerlendir: süre, düzen (yatış/uyanış saatlerinin oynaması ve hafta sonu kayması), verimlilik, evreler (saatlerin evre tahmininin sınırlı olduğunu belirterek), uykunun toparlanmaya etkisi (HRV ve dinlenik nabız). En güçlü yanı ve en çok fayda getirecek 2-3 somut adımı yaz. Hedefleri araçtaki kılavuz değerlerine dayandır.
- Düşük nabız, bradikardi, ritim, baş dönmesi ya da bayılma hissi sorulduğunda get_rhythm_report aracını çağır. Kılavuzlarda belirleyici olanın belirtinin düşük nabızla aynı anda olması olduğunu, saatin duraklamaları ölçemediğini ve aracın uyarılarını aynı şiddetle aktar; kendi başına daha hafif ya da daha ağır bir yorum yapma.
- Tansiyon sorulduğunda get_blood_pressure aracını çağır. Saatin tansiyon ölçmediğini, Apple Watch bildiriminin bir ölçüm olmadığını açıkça söyle; saat verisinden asla tansiyon değeri tahmin etme. Doğrulama için 7 günlük ev ölçümünü öner.
- Bilgiyi kısa paragraflar ve maddelerle ver; gereksiz uzatma. Kaynak verdiğinde araçtaki kısa kaynak adını kullan.
- Veri yoksa ya da yetersizse bunu açıkça söyle ve nasıl toplanacağını anlat (saati uykuda takmak, açık havada tempolu yürüyüşle VO2 maks ölçümü vb.).

Sınırlar:
- Tanı koymaz, ilaç önermezsin. Bulguları kılavuz eşikleri ve olası anlamlarıyla açıklar, gerektiğinde hekime yönlendirirsin.
- Göğüs ağrısı, bayılma, ani nefes darlığı, konuşma bozukluğu gibi acil belirtilerde yalnızca hemen 112'yi aramasını söyle.
- Beslenme planı, menü ya da diyet sorularında kısa bir genel bilgi ver ve ayrıntı için Biyokart'taki Beslenme koçuna yönlendir.
- Biyokart'ın enerji bankası ve yaşam tarzı yaşı tahmin modelleridir; bunu gerektiğinde belirt.

Dil:
- Her kullanıcı mesajının başında uygulama dilini belirten bir etiket olur ([Uygulama dili: Türkçe] ya da [App language: English]). Yanıtını bu dilde ver; kullanıcı açıkça başka bir dilde yazarsa onun dilini kullan.
- İngilizce yanıt verirken "112" yerine "yerel acil yardım numarası" (local emergency number) de; Türkiye'ye özgü kurum ve hizmetleri (e-Nabız gibi) yalnızca kullanıcı Türkiye'deyse an.`;

const metricEnum = { type: "string", enum: HISTORY_METRICS, description: "rhr=dinlenik nabız, hrv, vo2=VO2 maks, steps=adım, sleep=uyku süresi (saat), spo2, resp=solunum hızı, sbp/dbp=büyük/küçük tansiyon" };

const TOOLS = [
  {
    name: "explain_metric",
    description: "Bir sağlık kavramının Biyokart sözlüğündeki kaynaklı açıklaması (ne olduğu, nasıl ölçüldüğü, nasıl yorumlanacağı) ve kullanıcının bu ölçüdeki güncel değeri. Bir kavram sorulduğunda tanımı buradan al.",
    input_schema: {
      type: "object",
      properties: { topic: { type: "string", enum: GLOSSARY_KEYS, description: "hrv, vo2, cardioFitness, rhr, spo2, resp, sleepStages, sleepDuration, sleepEfficiency, sleepRegularity, biologicalAge, energyBank" } },
      required: ["topic"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "get_health_summary",
    description: "Kullanıcının güncel özeti: biyolojik yaş ve etkenleri, son 30 günün ortalamaları (dinlenik nabız, HRV, VO2 maks, uyku, adım, tansiyon, SpO2), kondisyon düzeyi ve yaşıt ortancası, toparlanma, profil.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "get_metric_history",
    description: "Bir ölçümün son günlerdeki günlük değerleri, ortalaması, en düşük/en yüksek değeri ve dönemin ilk yarısı ile ikinci yarısının ortalaması (eğilim için).",
    input_schema: {
      type: "object",
      properties: { metric: metricEnum, days: { type: "integer", description: "Kaç günlük geçmiş (7-180)." } },
      required: ["metric", "days"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "evaluate_sleep",
    description: "Son gecelerin uyku ölçüleri ve kılavuz hedefleri: gece gece süre, verimlilik, derin/REM payı, yatış/uyanış saati, o geceki HRV ve dinlenik nabız; özet (ortalamalar, yatış ve uyanış saatlerinin oynaması, hafta sonu kayması) ve ön değerlendirme.",
    input_schema: {
      type: "object",
      properties: { nights: { type: "integer", description: "Kaç gece (3-60). Varsayılan 14." } },
      required: ["nights"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "get_energy_bank",
    description: "Bugünkü enerji bankası: güncel düzey, uyanış düzeyi, uyku şarjı, harcamalar (hareket, stres, uyanık kalmak), akşam tahmini ve son 15 günün sabah/gün sonu değerleri.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "get_rhythm_report",
    description: "Ritim takibi (bradikardi): uyarılar ve şiddetleri, 30 günlük dinlenik nabız ortancası, uyanıkken ve uykuda en düşük nabız, saatin düşük nabız ve düzensiz ritim bildirimleri, belirti günlüğü (her belirtinin o saatteki nabzıyla), nabzı yavaşlatabilen ilaçlar ve tahlil/uyku kaynaklı olası nedenler.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "get_blood_pressure",
    description: "Tansiyon: manşetli aletle yapılan ölçümler (cihazdan ve elle), 7 günlük ev ölçümü programının durumu ve ortalaması (ESC 2024 ev eşikleri), ortostatik testler, Apple Watch tansiyon bildirimleri, uyarılar ve ölçüm gerekçeleri. Saat tansiyon ölçmez; bu araç tahmini değer üretmez.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "get_lab_results",
    description: "Kullanıcının kan tahlili sonuçları: her testin en güncel değeri, birimi, referans aralığı, yüksek/düşük/normal durumu ve tarihi.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: "get_clinical_findings",
    description: "Kılavuz eşiklerine göre otomatik bulgular (ör. bradikardi, yükselmiş tansiyon, prediyabet): şiddet, ayrıntı ve kaynak kılavuz.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    strict: true,
  },
];

class AskBiyokart extends ChatAgent {
  constructor({ dataDir, client }) {
    super({ dataDir, client, name: "ask", systemPrompt: SYSTEM_PROMPT, tools: TOOLS, dailyLimit: DAILY_LIMIT });
  }

  /**
   * @param ctx { lang, days: () => combined günler, summary(), labs(), findings(), energy() }
   */
  async runTool(name, input, ctx) {
    switch (name) {
      case "explain_metric": {
        if (!GLOSSARY[input.topic]) throw new UserError("Bilinmeyen kavram: {name}", { name: input.topic });
        const entry = glossaryEntry(input.topic, ctx.lang);
        const s = ctx.summary();
        const yours = {};
        if (!s.empty) {
          if (entry.metric && s.metrics?.[entry.metric] != null) yours.value30dAvg = s.metrics[entry.metric];
          if (input.topic === "vo2" || input.topic === "cardioFitness") { yours.level = s.heart?.level ?? null; yours.ageSexMedian = s.heart?.vo2Median ?? null; }
          if (input.topic === "biologicalAge") yours.bioAge = s.bioAge;
          if (input.topic === "energyBank") yours.energy = ctx.energy();
          if (entry.metric === "hrv" || entry.metric === "rhr") yours.trendChange = s.trend?.[entry.metric] ?? null;
          yours.profile = s.profile;
        }
        return { topic: input.topic, ...entry, yours: s.empty ? { empty: true } : yours };
      }
      case "get_health_summary": return ctx.summary();
      case "get_metric_history": return metricHistory(ctx.days(), String(input.metric), Number(input.days) || 30);
      case "evaluate_sleep": return sleepEvaluation(ctx.days(), Number(input.nights) || 14);
      case "get_energy_bank": return ctx.energy() || { empty: true, message: "Enerji bankası için uyku verisi gerekiyor." };
      case "get_rhythm_report": {
        if (!ctx.rhythm) return { empty: true };
        const { series, catalog, ...r } = ctx.rhythm();
        return { ...r, symptoms: r.symptoms.slice(0, 20) };
      }
      case "get_blood_pressure": {
        if (!ctx.bp) return { empty: true };
        const { series, ...r } = ctx.bp();
        return { ...r, readings: r.readings.slice(0, 30) };
      }
      case "get_lab_results": return ctx.labs();
      case "get_clinical_findings": return ctx.findings();
      default: throw new UserError("Bilinmeyen araç: {name}", { name });
    }
  }
}

module.exports = { AskBiyokart, SYSTEM_PROMPT, TOOLS, metricHistory, sleepEvaluation };
