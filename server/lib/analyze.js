"use strict";

// Günlük veri setinden biyolojik yaş, kalp, uyku ve toparlanma göstergelerini hesaplar.
// Değerler popülasyon normlarına dayalı tahminlerdir; tıbbi teşhis değildir.

const { UserError } = require("./ingest");

const DAY = 86400000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 0) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = (arr) => {
  const xs = arr.filter((x) => x != null && Number.isFinite(x));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const WINDOW_DAYS = 180;
const vo2Norm = (age, sex) => (sex === "f" ? 44 - 0.3 * age : 51 - 0.32 * age);
const hrvNorm = (age) => Math.max(20, 72 - 0.8 * age);

function cardioLevel(vo2, age, sex) {
  if (vo2 == null) return null;
  const r = vo2 / vo2Norm(age, sex);
  if (r < 0.85) return "Düşük";
  if (r < 0.95) return "Orta";
  if (r < 1.05) return "İyi";
  if (r < 1.15) return "Yüksek";
  return "Mükemmel";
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
  };
}

function bioAge(m, age, sex) {
  const f = [];
  if (m.vo2 != null) {
    const fitAge = sex === "f" ? (44 - m.vo2) / 0.3 : (51 - m.vo2) / 0.32;
    f.push({ key: "vo2", label: "VO₂ maks", years: clamp((fitAge - age) * 0.35, -6, 6) });
  }
  if (m.rhr != null) f.push({ key: "rhr", label: "Dinlenik nabız", years: clamp((m.rhr - 64) * 0.25, -4, 5) });
  if (m.hrv != null) {
    const n = hrvNorm(age);
    f.push({ key: "hrv", label: "HRV", years: clamp(((n - m.hrv) / n) * 8, -4, 5) });
  }
  if (m.sleepH != null) {
    const y = m.sleepH < 7 ? (7 - m.sleepH) * 1.5 : m.sleepH > 9 ? (m.sleepH - 9) * 0.6 : -0.5;
    f.push({ key: "sleep", label: "Uyku süresi", years: clamp(y, -1, 5) });
  }
  if (m.steps != null) {
    const y = m.steps < 8000 ? ((8000 - m.steps) / 1000) * 0.4 : -Math.min(1.5, ((m.steps - 8000) / 1000) * 0.25);
    f.push({ key: "steps", label: "Günlük adım", years: y });
  }
  f.forEach((x) => { x.years = round(x.years * 0.5, 1); });
  const sum = f.reduce((a, x) => a + x.years, 0);
  return { value: round(clamp(age + sum, Math.max(18, age - 15), age + 15), 1), factors: f };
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

function resolveProfile(ds, opts) {
  const lastDate = ds.days.length ? ds.days[ds.days.length - 1].date : new Date().toISOString().slice(0, 10);
  let age = Number(opts.age) || ds.profile.age || null;
  if (!age && ds.profile.birthDate) {
    age = Math.floor((Date.parse(lastDate) - Date.parse(ds.profile.birthDate)) / (365.25 * DAY));
  }
  const ageKnown = Boolean(age);
  age = clamp(age || 35, 18, 95);
  const sex = opts.sex === "f" || opts.sex === "m" ? opts.sex : ds.profile.sex || "m";
  return { age, sex, ageKnown, sexLabel: sex === "f" ? "Kadın" : "Erkek" };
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

function fmtH(h) {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return mm === 60 ? `${hh + 1} sa` : `${hh} sa ${String(mm).padStart(2, "0")} dk`;
}

function analyze(ds, opts = {}) {
  if (!ds.days.length) throw new UserError("Dosyada kullanılabilir sağlık kaydı bulunamadı.");
  const profile = resolveProfile(ds, opts);
  const lastDate = ds.days[ds.days.length - 1].date;
  // En fazla 6 aylık pencere; trend için ilk 30 gün son 30 günle karşılaştırılır
  const win = ds.days.filter((d) => daysBetween(d.date, lastDate) < WINDOW_DAYS);
  const span = daysBetween(win[0].date, lastDate) + 1;
  const recent = win.filter((d) => daysBetween(d.date, lastDate) < 30);
  const early = span >= 60 ? win.filter((d) => daysBetween(d.date, lastDate) >= span - 30) : [];
  const weeks = Math.max(4, Math.min(26, Math.ceil(span / 7)));
  const m = windowMetrics(recent);
  if (Object.values(m).every((v) => v == null)) {
    throw new UserError("Son 90 günde nabız, HRV, VO₂ maks, uyku ya da adım verisi bulunamadı.");
  }
  const e = early.length >= 7 ? windowMetrics(early) : null;

  const bio = bioAge(m, profile.age, profile.sex);
  const bioEarly = e ? bioAge(e, profile.age, profile.sex).value : null;
  const bioSeries = weekly(win, lastDate, weeks, (s) => bioAge(windowMetrics(s), profile.age, profile.sex).value);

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
    label: todayScore >= 70 ? "Yüklenmeye hazırsın" : todayScore >= 45 ? "Orta tempoda kal" : "Bugün dinlenmeyi seç",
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
      bio: bioEarly != null ? round(bio.value - bioEarly, 1) : null,
    },
    bioAge: { value: bio.value, delta: round(bio.value - profile.age, 1), factors: bio.factors, series: bioSeries },
    heart: { rhr: round(m.rhr), level: cardioLevel(m.vo2, profile.age, profile.sex), rhrSeries, hrvSeries },
    sleep,
    recovery,
  };
  analysis.insights = insights(analysis);
  return analysis;
}

const lowerLabel = (l) => (/^(VO|HRV)/.test(l) ? l : l.toLocaleLowerCase("tr"));

function insights(a) {
  const out = [];
  const { bioAge: b, metrics: m, trend: t, profile: p } = a;
  if (b.delta <= -1) out.push(`Biyolojik yaşın takvim yaşından ${Math.abs(Math.round(b.delta))} yıl genç görünüyor.`);
  else if (b.delta >= 1) out.push(`Biyolojik yaşın takvim yaşının ${Math.round(b.delta)} yıl üzerinde; en büyük kaldıraç aşağıdaki göstergelerde.`);
  else out.push("Biyolojik yaşın takvim yaşınla neredeyse aynı.");
  const worst = [...b.factors].sort((x, y) => y.years - x.years)[0];
  const best = [...b.factors].sort((x, y) => x.years - y.years)[0];
  if (best && best.years < 0) out.push(`En güçlü yanın ${lowerLabel(best.label)}: seni yaklaşık ${Math.abs(best.years).toLocaleString("tr")} yıl gençleştiriyor.`);
  if (worst && worst.years > 0.3) out.push(`${worst.label} biyolojik yaşına ${worst.years.toLocaleString("tr")} yıl ekliyor; geliştirmeye en açık alan bu.`);
  const months = Math.max(1, Math.round((a.period.days - 30) / 30));
  if (t.rhr != null && Math.abs(t.rhr) >= 1) out.push(`Dinlenik nabzın son ${months} ayda ${Math.abs(t.rhr).toLocaleString("tr")} bpm ${t.rhr < 0 ? "düştü" : "yükseldi"}.`);
  if (m.sleepH != null && m.sleepH < 7) out.push(`Son 30 günde ortalama ${fmtH(m.sleepH)} uyuyorsun; 7 saatin altı toparlanmayı yavaşlatır.`);
  if (a.recovery) out.push(`Bugünkü toparlanma skorun %${a.recovery.score}: ${a.recovery.label.toLocaleLowerCase("tr")}.`);
  if (!p.ageKnown) out.push("Verinde doğum tarihi yoktu; hesaplamada 35 yaş varsayıldı. Seçeneklerden yaşını girersen sonuç netleşir.");
  return out.slice(0, 5);
}

module.exports = { analyze, fmtH, mean, round };
