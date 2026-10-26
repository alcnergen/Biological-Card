"use strict";

// Enerji bankası: gün boyunca 0-100 arası bir enerji düzeyi.
// - Gece uykuyla dolar. Dolum doygunlaşan bir eğridir (boş depo hızlı, dolu depo yavaş dolar);
//   hızı uyku kalitesine bağlıdır: HRV ve dinlenik nabzın kişisel 30 günlük ortalamaya göre
//   durumu, derin+REM payı ve uyku verimliliği.
// - Gündüz harcanır: uyanık kalmanın temel maliyeti, hareket (aktif enerji) ve hareketle
//   açıklanamayan yüksek nabız (stres yükü).
// - Sakin, düşük nabızlı dönemler biraz geri doldurur.
// Bu bir tahmin modelidir; klinik bir ölçüm değildir. Katsayılar sade ve açıklanabilir tutulur.

const { localParts, pick } = require("./i18n");

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const median = (arr) => {
  const a = arr.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y);
  return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null;
};

const BASE_DRAIN_PER_HOUR = 2.2; // uyanık kalmanın maliyeti (16 saatte ~35 puan)
const KCAL_PER_POINT = 35; // 400 kcal'lik bir antrenman saati ~11 puan
const STEPS_KCAL = 0.04; // enerji kaydı yoksa adımdan yaklaşık kalori
const REST_BONUS = 3; // sakin bir saatte geri dolum
const START_FALLBACK = 30; // önceki günün bitişi bilinmiyorsa
const DEFAULT_WAKE = 7 * 60;
const DEFAULT_BED = 23 * 60;

const fmtClock = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Uyku kalitesi (0-1) ve bileşenleri */
function sleepQuality(day, base) {
  const s = day.sleep;
  if (!s || !s.total) return null;
  const parts = {};
  const eff = s.total / (s.total + (s.awake || 0));
  parts.efficiency = clamp((eff - 0.8) / 0.15, 0, 1);
  parts.stages = s.staged ? clamp(((s.deep + s.rem) / s.total - 0.25) / 0.2, 0, 1) : 0.5;
  parts.hrv = day.hrv != null && base.hrv ? clamp(0.5 + (day.hrv / base.hrv - 1) * 2.5, 0, 1) : 0.5;
  parts.rhr = day.rhr != null && base.rhr ? clamp(0.5 + (base.rhr - day.rhr) / 8, 0, 1) : 0.5;
  const score = 0.35 * parts.hrv + 0.2 * parts.rhr + 0.25 * parts.stages + 0.2 * parts.efficiency;
  return { score, parts, minutes: s.total };
}

/**
 * Gece dolumu: seviye = 100 − (100 − akşamki seviye) · e^(−k · saat), k = 0,05 + 0,30 · kalite.
 * İyi bir 8 saat (kalite 0,7) %30'dan ~%90'a, kötü bir 5 saat (kalite 0,1) ~%50'ye taşır.
 */
function sleepCharge(day, base, from) {
  const q = sleepQuality(day, base);
  if (!q) return { charge: 0, quality: null };
  const k = 0.05 + 0.3 * q.score;
  const to = 100 - (100 - from) * Math.exp(-k * (q.minutes / 60));
  return { charge: to - from, quality: q };
}

/** Bir saatin harcaması ve dolumu */
function hourEffect(h, rhr, fraction) {
  const steps = h.steps ?? 0;
  const kcal = h.energy ?? steps * STEPS_KCAL;
  const out = { base: BASE_DRAIN_PER_HOUR * fraction, activity: kcal / KCAL_PER_POINT, stress: 0, rest: 0 };
  if (h.hr != null && rhr) {
    // Hareketle açıklanan nabız artışı: 1500 adımlık saatte ~+22 atım
    const allowed = 12 + steps / 150;
    const excess = h.hr - rhr - allowed;
    if (excess > 0) out.stress = Math.min(6, excess / 4) * fraction;
    else if (h.hr <= rhr + 6 && steps < 100) out.rest = REST_BONUS * fraction;
  }
  return out;
}

/**
 * Bir günün enerji eğrisi.
 * @param endMin günün değerlendirileceği son dakika (bugünse şimdi, geçmiş günse yatış)
 */
function simulateDay(day, base, startLevel, endMin) {
  const wake = day.sleep?.wake ?? DEFAULT_WAKE;
  const totals = { base: 0, activity: 0, stress: 0, rest: 0 };
  let level = startLevel;
  const timeline = [{ t: wake, level: round(level) }];
  if (day.hours && day.hours.length) {
    const byHour = new Map(day.hours.map((h) => [h.h, h]));
    for (let hour = Math.floor(wake / 60); hour * 60 < endMin; hour++) {
      const from = Math.max(hour * 60, wake);
      const to = Math.min((hour + 1) * 60, endMin);
      if (to <= from) continue;
      const fraction = (to - from) / 60;
      // Saatin tamamı değil bir kısmı geçtiyse o saatin hareketini de oranla say
      const h = byHour.get(hour) || {};
      const scaled = { hr: h.hr, steps: h.steps != null ? h.steps * fraction : null, energy: h.energy != null ? h.energy * fraction : null };
      const e = hourEffect(scaled, base.rhr, fraction);
      for (const k of Object.keys(totals)) totals[k] += e[k];
      level = clamp(level - e.base - e.activity - e.stress + e.rest, 0, 100);
      timeline.push({ t: to, level: round(level) });
    }
    return { mode: "hourly", level, timeline, totals };
  }
  // Saatlik veri yoksa günlük toplamlardan yaklaşık hesap
  const awakeH = Math.max(0, (endMin - wake) / 60);
  const share = clamp(awakeH / 16, 0, 1);
  totals.base = BASE_DRAIN_PER_HOUR * awakeH;
  totals.activity = ((day.energy ?? (day.steps ?? 0) * STEPS_KCAL) * share) / KCAL_PER_POINT;
  if (day.hr != null && base.rhr) totals.stress = clamp((day.hr - base.rhr - 18) / 3, 0, 8) * share;
  level = clamp(startLevel - totals.base - totals.activity - totals.stress, 0, 100);
  timeline.push({ t: endMin, level: round(level) });
  return { mode: "daily", level, timeline, totals };
}

function status(level, L) {
  if (level >= 75) return { key: "full", label: L("Dolu", "Full") };
  if (level >= 50) return { key: "good", label: L("İyi", "Good") };
  if (level >= 25) return { key: "low", label: L("Düşük", "Low") };
  return { key: "empty", label: L("Tükenmiş", "Drained") };
}

function advice(level, totals, charge, isToday, forecast, L) {
  if (!isToday) return L("Bu gün tamamlandı; enerjin yatarken bu düzeydeydi.", "This day is over; this was your energy at bedtime.");
  if (level >= 75) return totals.activity < 6
    ? L("Enerjin yüksek: zorlu bir antrenman ya da yoğun bir iş için iyi bir gün.", "Your energy is high: a good day for a hard workout or demanding work.")
    : L("Enerjin hâlâ yüksek; günün geri kalanını rahat taşırsın.", "Your energy is still high; you'll comfortably carry the rest of the day.");
  if (level >= 50) return forecast != null && forecast < 25
    ? L("Bu tempoda akşama düşük kalabilirsin; öğleden sonra kısa bir mola ver.", "At this pace you may run low by evening; take a short break this afternoon.")
    : L("Dengeli bir gün: orta tempoda bir aktivite uygun.", "A balanced day: moderate activity suits you.");
  if (totals.stress > totals.activity && totals.stress > 6) return L("Enerjinin önemli kısmı hareketsizken yüksek seyreden nabızla gitti. Birkaç dakikalık yavaş nefes ya da kısa bir yürüyüş iyi gelir.", "Much of your energy went to an elevated heart rate while you were still. A few minutes of slow breathing or a short walk will help.");
  if (charge < 45) return L("Gece yeterince dolmadı. Bugün yoğun antrenmanı ertele, akşam erken yat.", "You didn't recharge enough overnight. Postpone hard training today and go to bed early.");
  return L("Enerjin düşük: hafif hareket, bol su ve erken yatış önerilir.", "Your energy is low: light movement, plenty of water and an early night are recommended.");
}

/**
 * Hesaptaki birleşik günlük veriden enerji bankası.
 * @param days combined().days (tarihe göre sıralı)
 * @param now hesap anı (test için)
 * @param tz  kullanıcının saat dilimi; "bugün" ve "şimdi" buna göre belirlenir
 * @param lang metinlerin dili (tr | en)
 */
function energyBank(days, { now = new Date(), tz = "Europe/Istanbul", lang = "tr" } = {}) {
  const L = pick(lang);
  const withSleep = days.filter((d) => d.sleep && d.sleep.total);
  if (!withSleep.length) return null;
  const { date: todayKey, minutes: nowMin } = localParts(now, tz);
  const recent = days.slice(-15);
  const byDate = new Map(days.map((d) => [d.date, d]));

  const history = [];
  let prevEnd = null;
  let last = null;
  for (const day of recent) {
    if (!day.sleep || !day.sleep.total) { prevEnd = null; continue; }
    const idx = days.indexOf(day);
    const window = days.slice(Math.max(0, idx - 30), idx);
    const base = { rhr: median(window.map((d) => d.rhr)) ?? day.rhr, hrv: median(window.map((d) => d.hrv)) ?? day.hrv };
    const { charge, quality } = sleepCharge(day, base, prevEnd ?? START_FALLBACK);
    const start = clamp((prevEnd ?? START_FALLBACK) + charge, 5, 100);
    const isToday = day.date === todayKey;
    const next = byDate.get(new Date(Date.parse(day.date) + 86400000).toISOString().slice(0, 10));
    const bed = next?.sleep?.bed != null ? next.sleep.bed + 1440 : DEFAULT_BED;
    const endMin = isToday ? Math.max(nowMin, (day.sleep.wake ?? DEFAULT_WAKE) + 1) : Math.min(bed, 1440 + 120);
    const sim = simulateDay(day, base, start, endMin);
    history.push({ date: day.date, start: round(start), end: round(sim.level) });
    last = { day, base, charge, quality, start, sim, isToday, endMin, prevEnd };
    prevEnd = sim.level;
  }
  if (!last) return null;

  const { day, charge, quality, start, sim, isToday, endMin } = last;
  // Bugünse 22:00'ye kadar yalnızca temel harcamayla tahmin
  const forecast = isToday && endMin < 22 * 60 ? round(clamp(sim.level - BASE_DRAIN_PER_HOUR * ((22 * 60 - endMin) / 60), 0, 100)) : null;
  const level = round(sim.level);
  return {
    date: day.date,
    isToday,
    mode: sim.mode,
    level,
    start: round(start),
    status: status(level, L),
    wakeAt: fmtClock(day.sleep.wake ?? DEFAULT_WAKE),
    bedAt: day.sleep.bed != null ? fmtClock(day.sleep.bed) : null,
    until: fmtClock(endMin),
    timeline: sim.timeline.map((p) => ({ t: p.t, time: fmtClock(p.t), level: p.level })),
    charge: { sleep: round(charge), rest: round(sim.totals.rest), carried: round(last.prevEnd ?? START_FALLBACK) },
    drain: { base: round(sim.totals.base), activity: round(sim.totals.activity), stress: round(sim.totals.stress) },
    sleepQuality: quality ? {
      score: round(quality.score * 100),
      hours: round(quality.minutes / 60, 1),
      parts: Object.fromEntries(Object.entries(quality.parts).map(([k, v]) => [k, round(v * 100)])),
    } : null,
    forecast,
    advice: advice(level, sim.totals, charge, isToday, forecast, L),
    history,
  };
}

module.exports = { energyBank, sleepQuality, hourEffect, simulateDay, BASE_DRAIN_PER_HOUR };
