"use strict";

// Günlük veri setinden biyolojik yaş, kalp, uyku ve toparlanma göstergelerini hesaplar.
// Değerler popülasyon normlarına dayalı tahminlerdir; tıbbi teşhis değildir.

const { UserError } = require("./ingest");
const { biologicalAge, lifestyleAge, vo2Median, PHENO_KEYS } = require("./science");
const { clinicalFindings } = require("./findings");
const { latestLabs } = require("./labs");
const { pick, locale } = require("./i18n");

const DAY = 86400000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 0) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = (arr) => {
  const xs = arr.filter((x) => x != null && Number.isFinite(x));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const WINDOW_DAYS = 180;
// Kondisyon seviyesi: FRIEND 2015 yaş ve cinsiyet ortancasına oranla
const CARDIO_LEVELS = {
  low: ["Düşük", "Low"], fair: ["Orta", "Fair"], good: ["İyi", "Good"], high: ["Yüksek", "High"], excellent: ["Mükemmel", "Excellent"],
};
function cardioLevelKey(vo2, age, sex) {
  if (vo2 == null) return null;
  const r = vo2 / vo2Median(age, sex);
  if (r < 0.85) return "low";
  if (r < 0.95) return "fair";
  if (r < 1.05) return "good";
  if (r < 1.15) return "high";
  return "excellent";
}

function rhrOf(d) {
  if (d.rhr != null) return d.rhr;
  return d.hrMin != null ? d.hrMin + 2 : null;
}

function windowMetrics(days) {
  return {
    rhr: mean(days.map(rhrOf)),
    hrv: mean(days.map((d) => d.hrv)),
    vo2: mean(days.map((d) => d.vo2)),
    sleepH: mean(days.map((d) => (d.sleep ? d.sleep.total / 60 : null))),
    steps: mean(days.map((d) => d.steps)),
    sbp: mean(days.map((d) => d.sbp)),
    dbp: mean(days.map((d) => d.dbp)),
    spo2: mean(days.map((d) => d.spo2)),
    resp: mean(days.map((d) => d.resp)),
  };
}


function sleepScore(night) {
  if (!night) return null;
  const dur = Math.min(1, night.total / 480) * 50;
  if (!night.staged) return Math.round(dur * 1.6 + 10);
  const deepPct = night.deep / night.total;
  const remPct = night.rem / night.total;
  const deepPts = 25 * clamp(1 - Math.abs(deepPct - 0.18) / 0.15, 0, 1);
  const remPts = 25 * clamp(1 - Math.abs(remPct - 0.22) / 0.15, 0, 1);
  return Math.round(dur + deepPts + remPts);
}

function recoveryFor(day, base) {
  const parts = [];
  if (day.hrv != null && base.hrv) parts.push([0.45, clamp(50 + (day.hrv / base.hrv - 1) * 250, 0, 100)]);
  const r = rhrOf(day);
  if (r != null && base.rhr) parts.push([0.25, clamp(50 + (base.rhr - r) * 6, 0, 100)]);
  if (day.sleep) parts.push([0.3, clamp((day.sleep.total / 480) * 100, 0, 100)]);
  if (!parts.length) return null;
  const w = parts.reduce((a, p) => a + p[0], 0);
  return Math.round(parts.reduce((a, p) => a + p[0] * p[1], 0) / w);
}

function resolveProfile(ds, opts, L = pick("tr")) {
  const lastDate = ds.days.length ? ds.days[ds.days.length - 1].date : new Date().toISOString().slice(0, 10);
  let age = Number(opts.age) || ds.profile.age || null;
  if (!age && ds.profile.birthDate) {
    age = Math.floor((Date.parse(lastDate) - Date.parse(ds.profile.birthDate)) / (365.25 * DAY));
  }
  const ageKnown = Boolean(age);
  age = clamp(age || 35, 18, 95);
  const sex = opts.sex === "f" || opts.sex === "m" ? opts.sex : ds.profile.sex || "m";
  return { age, sex, ageKnown, sexLabel: sex === "f" ? L("Kadın", "Female") : L("Erkek", "Male") };
}

function weekly(days, lastDate, weeks, fn) {
  const out = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const slice = days.filter((d) => {
      const ago = daysBetween(d.date, lastDate);
      return ago >= w * 7 && ago < (w + 1) * 7;
    });
    out.push(slice.length ? fn(slice) : null);
  }
  return out;
}

function fmtH(h, lang = "tr") {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  const [hu, mu] = lang === "en" ? ["h", "min"] : ["sa", "dk"];
  return mm === 60 ? `${hh + 1} ${hu}` : `${hh} ${hu} ${String(mm).padStart(2, "0")} ${mu}`;
}

/** @param opts { age, sex, lang } — lang: metinlerin dili (tr | en) */
function analyze(ds, opts = {}) {
  if (!ds.days.length) throw new UserError("Dosyada kullanılabilir sağlık kaydı bulunamadı.");
  const lang = opts.lang === "en" ? "en" : "tr";
  const L = pick(lang);
  const profile = resolveProfile(ds, opts, L);
  const lastDate = ds.days[ds.days.length - 1].date;
  // En fazla 6 aylık pencere; trend için ilk 30 gün son 30 günle karşılaştırılır
  const win = ds.days.filter((d) => daysBetween(d.date, lastDate) < WINDOW_DAYS);
  const span = daysBetween(win[0].date, lastDate) + 1;
  const recent = win.filter((d) => daysBetween(d.date, lastDate) < 30);
  const early = span >= 60 ? win.filter((d) => daysBetween(d.date, lastDate) >= span - 30) : [];
  const weeks = Math.max(4, Math.min(26, Math.ceil(span / 7)));
  const m = windowMetrics(recent);
  if (["rhr", "hrv", "vo2", "sleepH", "steps", "sbp", "spo2"].every((k) => m[k] == null)) {
    throw new UserError("Son 30 günde nabız, HRV, VO₂ maks, uyku, adım ya da tansiyon verisi bulunamadı.");
  }
  const e = early.length >= 7 ? windowMetrics(early) : null;

  // Biyolojik yaş: son 12 ayda tam kan paneli varsa PhenoAge, yoksa yaşam tarzı yaşı
  const latest = latestLabs(ds.labs || [], { today: new Date(`${lastDate}T12:00:00`) });
  const phenoComplete = PHENO_KEYS.every((k) => latest[k]);
  const labValues = Object.fromEntries(Object.entries(latest).map(([k, v]) => [k, v.value]));
  const labsDate = phenoComplete ? PHENO_KEYS.map((k) => latest[k].date).sort().pop() : null;
  const lifeInput = (x) => ({ vo2: x.vo2, rhr: x.rhr, steps: x.steps, sleepH: x.sleepH, sbp: x.sbp });
  const bio = biologicalAge({ age: profile.age, sex: profile.sex, metrics: lifeInput(m), labs: phenoComplete ? labValues : null, labsDate, lang });
  const lifeEarly = e ? lifestyleAge(lifeInput(e), profile.age, profile.sex).value : null;
  const bioSeries = weekly(win, lastDate, weeks, (s) => lifestyleAge(lifeInput(windowMetrics(s)), profile.age, profile.sex).value);

  // Kalp
  const rhrSeries = weekly(win, lastDate, weeks, (s) => round(mean(s.map(rhrOf)), 1));
  const hrvSeries = weekly(win, lastDate, weeks, (s) => round(mean(s.map((d) => d.hrv)), 1));

  // Uyku
  const nights = win.filter((d) => d.sleep);
  const lastNight = nights[nights.length - 1] || null;
  const recentNights = nights.filter((d) => daysBetween(d.date, lastDate) < 7);
  const sleepScores = recentNights.map((d) => sleepScore(d.sleep));
  const sleep = nights.length
    ? {
        score: Math.round(mean(sleepScores) ?? sleepScore(lastNight.sleep)),
        avgH: round(mean(recentNights.map((d) => d.sleep.total / 60)), 2),
        lastNight: {
          date: lastNight.date,
          total: Math.round(lastNight.sleep.total),
          deep: Math.round(lastNight.sleep.deep),
          rem: Math.round(lastNight.sleep.rem),
          core: Math.round(lastNight.sleep.core),
          awake: Math.round(lastNight.sleep.awake),
          staged: lastNight.sleep.staged,
          score: sleepScore(lastNight.sleep),
        },
        series: nights.slice(-14).map((d) => ({ date: d.date, h: round(d.sleep.total / 60, 2), deep: round(d.sleep.deep / 60, 2), rem: round(d.sleep.rem / 60, 2) })),
      }
    : null;

  // Toparlanma: her gün kendi önceki 30 günlük ortalamasına göre
  const base = { hrv: m.hrv, rhr: m.rhr };
  const week = win.slice(-7).map((d) => ({ date: d.date, score: recoveryFor(d, base) }));
  const todayScore = week.length ? week[week.length - 1].score : null;
  const recovery = todayScore == null ? null : {
    score: todayScore,
    week,
    label: todayScore >= 70 ? L("Yüklenmeye hazırsın", "Ready to push") : todayScore >= 45 ? L("Orta tempoda kal", "Keep a moderate pace") : L("Bugün dinlenmeyi seç", "Choose rest today"),
    hrvVsBase: win[win.length - 1].hrv != null && m.hrv ? round((win[win.length - 1].hrv / m.hrv - 1) * 100) : null,
    sleepDebt: recentNights.length ? Math.max(0, Math.round(recentNights.reduce((a, d) => a + Math.max(0, 450 - d.sleep.total), 0))) : null,
  };

  const analysis = {
    profile,
    source: ds.sourceName,
    records: ds.records,
    period: { from: win[0].date, to: lastDate, days: daysBetween(win[0].date, lastDate) + 1 },
    metrics: {
      rhr: round(m.rhr), hrv: round(m.hrv), vo2: round(m.vo2, 1), sleepH: round(m.sleepH, 2), steps: m.steps == null ? null : Math.round(m.steps),
    },
    trend: {
      rhr: e && e.rhr != null && m.rhr != null ? round(m.rhr - e.rhr, 1) : null,
      hrv: e && e.hrv != null && m.hrv != null ? round(m.hrv - e.hrv, 1) : null,
      bio: lifeEarly != null && bio.lifestyle ? round(bio.lifestyle.value - lifeEarly, 1) : null,
    },
    bioAge: { ...bio, series: bioSeries },
    heart: { rhr: round(m.rhr), levelKey: cardioLevelKey(m.vo2, profile.age, profile.sex), level: null, vo2Median: vo2Median(profile.age, profile.sex), rhrSeries, hrvSeries },
    sleep,
    recovery,
    labs: latest,
    series: chartSeries(win, lastDate, weeks),
  };
  Object.assign(analysis.metrics, { sbp: round(m.sbp), dbp: round(m.dbp), spo2: round(m.spo2, 1), resp: round(m.resp, 1) });
  const lk = analysis.heart.levelKey;
  analysis.heart.level = lk ? L(...CARDIO_LEVELS[lk]) : null;
  analysis.lang = lang;
  analysis.findings = clinicalFindings(findingInputs(analysis, recent, win, lastDate), lang);
  analysis.insights = insights(analysis, lang);
  return analysis;
}

// Panel ve uygulamadaki grafikler için haftalık seriler
function chartSeries(win, lastDate, weeks) {
  const avgOf = (k) => (s) => round(mean(s.map((d) => (k === "rhr" ? rhrOf(d) : d[k]))), 1);
  const start = (w) => new Date(Date.parse(lastDate) - (w * 7 + 6) * DAY).toISOString().slice(0, 10);
  return {
    weeks: Array.from({ length: weeks }, (_, i) => start(weeks - 1 - i)),
    rhr: weekly(win, lastDate, weeks, avgOf("rhr")),
    hrv: weekly(win, lastDate, weeks, avgOf("hrv")),
    vo2: weekly(win, lastDate, weeks, avgOf("vo2")),
    steps: weekly(win, lastDate, weeks, (s) => { const v = mean(s.map((d) => d.steps)); return v == null ? null : Math.round(v); }),
    sleep: weekly(win, lastDate, weeks, (s) => round(mean(s.map((d) => (d.sleep ? d.sleep.total / 60 : null))), 2)),
    spo2: weekly(win, lastDate, weeks, avgOf("spo2")),
    sbp: weekly(win, lastDate, weeks, avgOf("sbp")),
    dbp: weekly(win, lastDate, weeks, avgOf("dbp")),
  };
}

function findingInputs(a, recent, win, lastDate) {
  const rhrDays = recent.map(rhrOf).filter((v) => v != null);
  const events = { afib: 0, lowHr: 0, highHr: 0 };
  recent.forEach((d) => { if (d.events) for (const k of Object.keys(events)) events[k] += d.events[k] || 0; });
  const bpDays = recent.filter((d) => d.sbp != null || d.dbp != null);
  const last7 = win.filter((d) => daysBetween(d.date, lastDate) < 7);
  const prev30 = win.filter((d) => { const ago = daysBetween(d.date, lastDate); return ago >= 7 && ago < 37; });
  const h7 = mean(last7.map((d) => d.hrv));
  const h30 = mean(prev30.map((d) => d.hrv));
  return {
    age: a.profile.age,
    sex: a.profile.sex,
    rhrAvg: rhrDays.length ? mean(rhrDays) : null,
    rhrMin: rhrDays.length ? Math.min(...rhrDays) : null,
    events,
    spo2Avg: a.metrics.spo2,
    spo2Min: (() => { const v = recent.map((d) => d.spo2Min).filter((x) => x != null); return v.length ? Math.min(...v) : null; })(),
    spo2LowNights: recent.filter((d) => d.spo2Min != null && d.spo2Min < 90).length,
    respAvg: a.metrics.resp,
    bp: bpDays.length ? { sbp: mean(bpDays.map((d) => d.sbp)), dbp: mean(bpDays.map((d) => d.dbp)), n: bpDays.length } : null,
    sleepH: a.metrics.sleepH,
    vo2: a.metrics.vo2,
    steps: a.metrics.steps,
    hrvChangePct: h7 != null && h30 ? ((h7 - h30) / h30) * 100 : null,
    labs: a.labs,
  };
}

function insights(a, lang = "tr") {
  const L = pick(lang);
  const loc = locale(lang);
  const lower = (l) => l.charAt(0).toLocaleLowerCase(loc) + l.slice(1);
  const n = (v) => v.toLocaleString(loc);
  const out = [];
  const { bioAge: b, metrics: m, trend: t, profile: p } = a;
  const yrs = (v) => (lang === "en" ? `${v} year${v === 1 ? "" : "s"}` : `${v} yıl`);
  const how = b.method === "phenoage" ? L("Kan tahlillerine göre (PhenoAge) biyolojik yaşın", "Your biological age from blood tests (PhenoAge) is") : L("Saat verine göre tahmini biyolojik yaşın", "Your estimated biological age from watch data is");
  if (b.delta <= -1) out.push(L(`${how} takvim yaşından ${Math.abs(Math.round(b.delta))} yıl genç.`, `${how} ${yrs(Math.abs(Math.round(b.delta)))} younger than your calendar age.`));
  else if (b.delta >= 1) out.push(L(`${how} takvim yaşının ${Math.round(b.delta)} yıl üzerinde.`, `${how} ${yrs(Math.round(b.delta))} above your calendar age.`));
  else out.push(L(`${how} takvim yaşınla neredeyse aynı.`, `${how} almost the same as your calendar age.`));
  if (b.method !== "phenoage") out.push(L("Kan tahlili eklersen biyolojik yaşın klinik olarak doğrulanmış PhenoAge yöntemiyle hesaplanır.", "Add a blood test and your biological age will be calculated with the clinically validated PhenoAge method."));
  const worst = [...b.factors].sort((x, y) => y.years - x.years)[0];
  const best = [...b.factors].sort((x, y) => x.years - y.years)[0];
  if (best && best.years < 0) out.push(L(`En güçlü yanın ${lower(best.label)}: yaklaşık ${n(Math.abs(best.years))} yıllık avantaj (${best.source}).`, `Your strongest area is ${lower(best.label)}: about a ${n(Math.abs(best.years))}-year advantage (${best.source}).`));
  if (worst && worst.years > 0.3) out.push(L(`${worst.label} yaklaşık ${n(worst.years)} yıl ekliyor; geliştirmeye en açık alan bu (${worst.source}).`, `${worst.label} adds about ${n(worst.years)} years; this is your biggest opportunity (${worst.source}).`));
  const months = Math.max(1, Math.round((a.period.days - 30) / 30));
  if (t.rhr != null && Math.abs(t.rhr) >= 1) out.push(L(`Dinlenik nabzın son ${months} ayda ${n(Math.abs(t.rhr))} bpm ${t.rhr < 0 ? "düştü" : "yükseldi"}.`, `Your resting heart rate ${t.rhr < 0 ? "dropped" : "rose"} by ${n(Math.abs(t.rhr))} bpm over the last ${months} month${months === 1 ? "" : "s"}.`));
  if (m.sleepH != null && m.sleepH < 7) out.push(L(`Son 30 günde ortalama ${fmtH(m.sleepH)} uyuyorsun; 7 saatin altı toparlanmayı yavaşlatır.`, `You've averaged ${fmtH(m.sleepH, "en")} of sleep over the last 30 days; less than 7 hours slows recovery.`));
  if (a.recovery) out.push(L(`Bugünkü toparlanma skorun %${a.recovery.score}: ${a.recovery.label.toLocaleLowerCase("tr")}.`, `Your recovery score today is ${a.recovery.score}%: ${lower(a.recovery.label)}.`));
  if (!p.ageKnown) out.push(L("Verinde doğum tarihi yoktu; hesaplamada 35 yaş varsayıldı. Seçeneklerden yaşını girersen sonuç netleşir.", "Your data had no date of birth, so an age of 35 was assumed. Enter your age in the options for a more precise result."));
  return out.slice(0, 6);
}

module.exports = { analyze, fmtH, mean, round };
