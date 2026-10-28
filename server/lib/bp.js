"use strict";

// Tansiyon: saat tansiyon ölçmez. Bu modül tahmini bir sayı üretmez; şunları yapar:
// - Doğrulanmış manşetli aletle 7 günlük ev ölçümü (ESC 2024): sabah ve akşam ikişer ölçüm,
//   ilk gün atılır, kalan günlerin ortalaması evde ≥135/85 ise yüksek tansiyon sayılır.
// - Apple Watch'un FDA onaylı tansiyon bildirimini (değer taşımaz) ölçüme çağrı olarak kullanır.
// - Ayağa kalkınca düşüşü yakalamak için ortostatik test (Freeman ve ark. 2011 uzlaşısı).
// - Ölçüm yoksa yaş ve saatin gördüğü risk durumlarıyla ölçme gerekçesi gösterir.
// Şiddet: info < watch (izle) < consult (hekime danış) < urgent (acil)

const crypto = require("node:crypto");
const { pick, localParts } = require("./i18n");
const { UserError } = require("./ingest");

const SOURCES = {
  esc2024: {
    tr: "McEvoy ve ark., 2024 ESC yükselmiş tansiyon ve hipertansiyon kılavuzu, Eur Heart J 2024",
    en: "McEvoy et al., 2024 ESC guidelines for elevated blood pressure and hypertension, Eur Heart J 2024",
    doi: "10.1093/eurheartj/ehae178",
  },
  esh2023: {
    tr: "Mancia ve ark., 2023 ESH arteriyel hipertansiyon kılavuzu, J Hypertens 2023",
    en: "Mancia et al., 2023 ESH guidelines for the management of arterial hypertension, J Hypertens 2023",
    doi: "10.1097/HJH.0000000000003480",
  },
  acc2017: {
    tr: "Whelton ve ark., 2017 ACC/AHA tansiyon kılavuzu, Hypertension 2018",
    en: "Whelton et al., 2017 ACC/AHA blood pressure guideline, Hypertension 2018",
    doi: "10.1161/HYP.0000000000000065",
  },
  oh2011: {
    tr: "Freeman ve ark., ortostatik hipotansiyon uzlaşı tanımı, Clin Auton Res 2011",
    en: "Freeman et al., consensus statement on the definition of orthostatic hypotension, Clin Auton Res 2011",
    doi: "10.1007/s10286-011-0119-5",
  },
};

const PROGRAM_DAYS = 7;
const LEVELS = ["info", "watch", "consult", "urgent"];

// --- Doğrulama ---------------------------------------------------------------------------------

function cleanReading(input, now = new Date()) {
  const sys = Number(input.sys);
  const dia = Number(input.dia);
  if (!Number.isFinite(sys) || sys < 50 || sys > 300) throw new UserError("Büyük tansiyon 50 ile 300 arasında olmalı.");
  if (!Number.isFinite(dia) || dia < 25 || dia > 200) throw new UserError("Küçük tansiyon 25 ile 200 arasında olmalı.");
  if (dia >= sys) throw new UserError("Küçük tansiyon büyük tansiyondan düşük olmalı.");
  let pulse = null;
  if (input.pulse != null && input.pulse !== "") {
    pulse = Number(input.pulse);
    if (!Number.isFinite(pulse) || pulse < 20 || pulse > 250) throw new UserError("Nabız 20 ile 250 arasında olmalı.");
    pulse = Math.round(pulse);
  }
  const at = input.at ? new Date(input.at) : now;
  if (Number.isNaN(at.getTime())) throw new UserError("Geçersiz zaman.");
  if (at - now > 5 * 60000) throw new UserError("Ölçüm zamanı gelecekte olamaz.");
  if (now - at > 2 * 365 * 86400000) throw new UserError("Ölçüm zamanı en fazla iki yıl önce olabilir.");
  return { sys: Math.round(sys), dia: Math.round(dia), pulse, at: at.toISOString() };
}

function newReading(input, now = new Date()) {
  return { id: crypto.randomUUID(), ...cleanReading(input, now), source: "manual", createdAt: now.toISOString() };
}

function newOrthostatic(input, now = new Date()) {
  const part = (p, label) => {
    if (!p) throw new UserError("{label} ölçümünü gir.", { label });
    const r = cleanReading({ ...p, at: input.at }, now);
    return { sys: r.sys, dia: r.dia, pulse: r.pulse };
  };
  const lying = part(input.lying, "Yatarken");
  const stand1 = part(input.stand1, "Ayakta 1. dakika");
  const stand3 = input.stand3 && input.stand3.sys ? part(input.stand3, "Ayakta 3. dakika") : null;
  const at = input.at ? new Date(input.at) : now;
  return { id: crypto.randomUUID(), at: at.toISOString(), lying, stand1, stand3, createdAt: now.toISOString() };
}

// --- Yardımcılar -------------------------------------------------------------------------------

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (v) => (v == null ? null : Math.round(v));
/** Sabah 04:00-12:00, akşam 16:00-24:00; arası "diğer" */
const sessionOf = (minute) => (minute >= 240 && minute < 720 ? "morning" : minute >= 960 ? "evening" : "other");

/** Ev ölçümünü ESC 2024 eşikleriyle sınıflar (evde: ≥135/85 hipertansiyon, 120-134/70-84 yükselmiş) */
function classifyHome(sys, dia) {
  if (sys >= 135 || dia >= 85) return "hypertension";
  if (sys >= 120 || dia >= 70) return "elevated";
  if (sys < 90) return "low";
  return "normal";
}

/** Ortostatik test: 3 dakika içinde büyükte ≥20 ya da küçükte ≥10 düşüş; yatarken yüksekse büyükte ≥30 */
function orthostaticResult(t) {
  const standing = [t.stand1, t.stand3].filter(Boolean);
  const sysDrop = Math.max(...standing.map((s) => t.lying.sys - s.sys));
  const diaDrop = Math.max(...standing.map((s) => t.lying.dia - s.dia));
  const sysLimit = t.lying.sys >= 140 ? 30 : 20;
  const positive = sysDrop >= sysLimit || diaDrop >= 10;
  const pulses = standing.map((s) => s.pulse).filter((p) => p != null);
  const hrRise = t.lying.pulse != null && pulses.length ? Math.max(...pulses) - t.lying.pulse : null;
  return { sysDrop, diaDrop, sysLimit, positive, hrRise };
}

// --- Değerlendirme -----------------------------------------------------------------------------

/**
 * @param ds    birleşik sağlık verisi (days[].bpReadings, days[].events.htn, profil)
 * @param store { readings, program, programs, ortho }
 * @param extra { symptoms: ritim günlüğündeki belirtiler, age }
 */
function bpReport(ds, store = {}, { now = new Date(), tz = "Europe/Istanbul", lang = "tr", symptoms = [], age = null } = {}) {
  const L = pick(lang);
  const today = localParts(now, tz).date;
  const days = (ds.days || []).filter((d) => d.date <= today);

  // Tüm ölçümler: cihazdan gelenler (yerel tarih + dakika) ve elle girilenler
  const readings = [];
  for (const d of days) for (const [minute, sys, dia, pulse] of d.bpReadings || []) readings.push({ date: d.date, minute, sys, dia, pulse, source: "device" });
  for (const r of store.readings || []) {
    const p = localParts(new Date(r.at), tz);
    readings.push({ id: r.id, date: p.date, minute: p.minutes, sys: r.sys, dia: r.dia, pulse: r.pulse, source: "manual", at: r.at });
  }
  // Aynı dakikadaki tekrarlar (alet hem Sağlık'a yazmış hem elle girilmiş) tek sayılır
  const seen = new Set();
  const all = readings.sort((a, b) => b.date.localeCompare(a.date) || b.minute - a.minute).filter((r) => {
    const k = `${r.date}-${r.minute}-${r.sys}-${r.dia}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((r) => ({ ...r, session: sessionOf(r.minute), class: classifyHome(r.sys, r.dia) }));
  const within = (n) => all.filter((r) => r.date > addDays(today, -n));
  const last = all[0] || null;

  // Günlük ortalamalar (son 90 gün) — grafik için
  const byDate = new Map();
  for (const r of within(90)) { const x = byDate.get(r.date) || []; x.push(r); byDate.set(r.date, x); }
  const series = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, rs]) => ({ date, sys: round(mean(rs.map((r) => r.sys))), dia: round(mean(rs.map((r) => r.dia))), n: rs.length }));

  // 7 günlük ev ölçümü
  const program = store.program && !store.program.cancelledAt ? evaluateProgram(store.program, all, today) : null;

  const alerts = [];
  const add = (a) => alerts.push(a);
  const fmt = (r) => `${r.sys}/${r.dia}`;

  // 1) Çok yüksek ölçüm (son 7 gün)
  const crisis = within(7).find((r) => r.sys >= 180 || r.dia >= 120);
  if (crisis) {
    add({
      id: "crisis", level: "urgent",
      title: L("Çok yüksek tansiyon ölçümü", "Very high blood pressure reading"),
      detail: L(`${crisis.date} tarihinde ${fmt(crisis)} mmHg ölçüldü.`, `A reading of ${fmt(crisis)} mmHg was taken on ${crisis.date}.`),
      action: L("5 dakika oturarak dinlen ve tekrar ölç. Göğüs ağrısı, nefes darlığı, şiddetli baş ağrısı, görme bozukluğu, konuşma güçlüğü ya da kolda/bacakta güçsüzlük varsa hemen 112'yi ara. Belirti yoksa ve değer yine bu düzeydeyse bugün hekimine ulaş.",
        "Sit and rest for 5 minutes, then measure again. If you have chest pain, shortness of breath, a severe headache, vision problems, trouble speaking or weakness in an arm or leg, call your local emergency number now. If you have no symptoms but the reading is still this high, contact your doctor today."),
      source: "acc2017",
    });
  }

  // 2) 7 günlük ölçümün sonucu
  if (program?.result) {
    const res = program.result;
    if (res.class === "hypertension") {
      add({
        id: "program-high", level: "consult",
        title: L("Ev ölçümlerinde yüksek tansiyon", "High blood pressure on home readings"),
        detail: L(`${res.days} günün ${res.n} ölçümünün ortalaması ${res.sys}/${res.dia} mmHg (ilk gün hariç). Evde 135/85 ve üstü yüksek tansiyon sayılır.`,
          `The average of ${res.n} readings over ${res.days} days is ${res.sys}/${res.dia} mmHg (first day excluded). At home, 135/85 or higher counts as high blood pressure.`),
        action: L("Bu sonucu ve raporu hekimine göster; tanı ve tedavi kararı hekimindir. Tuzu azaltmak, düzenli hareket ve kilo kontrolü kılavuzların ilk önerileridir.",
          "Show this result and the report to your doctor; diagnosis and treatment are their decision. Cutting salt, regular activity and weight control are the guidelines' first recommendations."),
        source: "esc2024",
      });
    } else if (res.class === "elevated") {
      add({
        id: "program-elevated", level: "watch",
        title: L("Ev ölçümlerinde yükselmiş tansiyon", "Elevated blood pressure on home readings"),
        detail: L(`Ortalama ${res.sys}/${res.dia} mmHg (${res.n} ölçüm). Evde 120-134 / 70-84 "yükselmiş" aralıktır.`, `Average ${res.sys}/${res.dia} mmHg (${res.n} readings). At home, 120–134 / 70–84 is the "elevated" range.`),
        action: L("ESC 2024 bu aralıkta yaşam tarzı değişikliklerini ve kişinin kalp-damar riskine göre hekim değerlendirmesini önerir. Bir sonraki kontrolünde sonucu hekiminle paylaş.",
          "ESC 2024 recommends lifestyle changes in this range and a doctor's assessment based on your cardiovascular risk. Share the result with your doctor at your next check-up."),
        source: "esc2024",
      });
    } else if (res.class === "low") {
      add({
        id: "program-low", level: "watch",
        title: L("Ev ölçümlerinde düşük tansiyon", "Low blood pressure on home readings"),
        detail: L(`Ortalama ${res.sys}/${res.dia} mmHg.`, `Average ${res.sys}/${res.dia} mmHg.`),
        action: L("Belirti yoksa düşük tansiyon genellikle sorun değildir. Baş dönmesi ya da bayılma hissi varsa hekimine danış.", "Low blood pressure without symptoms is usually not a problem. If you feel dizzy or faint, talk to your doctor."),
        source: "esc2024",
      });
    }
  }

  // 3) Apple Watch tansiyon bildirimi
  const htnEvents = days.filter((d) => d.date > addDays(today, -90) && d.events?.htn).map((d) => d.date);
  if (htnEvents.length) {
    const lastEvent = htnEvents[htnEvents.length - 1];
    const confirmed = program?.result && program.startDate >= lastEvent;
    if (!confirmed) {
      add({
        id: "watch-htn", level: "consult",
        title: L("Saatin yüksek tansiyon örüntüsü bildirdi", "Your watch reported a pattern of high blood pressure"),
        detail: L(`Apple Watch ${lastEvent} tarihinde, son 30 günlük verisinde yüksek tansiyonla uyumlu bir örüntü bildirdi. Bu bildirim bir ölçüm değildir.`,
          `On ${lastEvent}, Apple Watch reported a pattern consistent with high blood pressure in its last 30 days of data. This notification is not a measurement.`),
        action: L("Doğrulanmış manşetli bir aletle 7 günlük ev ölçümünü başlat ve sonucu hekiminle paylaş.", "Start a 7-day home measurement with a validated cuff device and share the result with your doctor."),
        source: "esc2024",
      });
    }
  }

  // 4) Program yokken son 30 günün ortalaması yüksekse doğrulamaya çağır
  const recent = within(30);
  if (!program?.result && recent.length >= 6) {
    const s = round(mean(recent.map((r) => r.sys)));
    const d = round(mean(recent.map((r) => r.dia)));
    if (s >= 135 || d >= 85) {
      add({
        id: "recent-high", level: "consult",
        title: L("Son ölçümlerin yüksek", "Your recent readings are high"),
        detail: L(`Son 30 günde ${recent.length} ölçümün ortalaması ${s}/${d} mmHg.`, `The average of ${recent.length} readings in the last 30 days is ${s}/${d} mmHg.`),
        action: L("Sonucu doğrulamak için 7 günlük ev ölçümünü başlat; tek tek ölçümler yanıltıcı olabilir.", "Start the 7-day home measurement to confirm this; individual readings can be misleading."),
        source: "esc2024",
      });
    }
  }

  // 5) Ortostatik test ve düşük ölçümler
  const ortho = (store.ortho || []).slice().sort((a, b) => b.at.localeCompare(a.at)).map((t) => ({ ...t, result: orthostaticResult(t) }));
  const recentOrtho = ortho.find((t) => now - new Date(t.at) <= 180 * 86400000);
  if (recentOrtho?.result.positive) {
    add({
      id: "orthostatic", level: "consult",
      title: L("Ayağa kalkınca tansiyon düşüyor", "Blood pressure drops when you stand up"),
      detail: L(`Son testte ayağa kalkınca büyük tansiyon ${recentOrtho.result.sysDrop}, küçük tansiyon ${recentOrtho.result.diaDrop} mmHg düştü. Bu, ortostatik hipotansiyon tanımına uyuyor.`,
        `In your latest test, systolic pressure fell by ${recentOrtho.result.sysDrop} and diastolic by ${recentOrtho.result.diaDrop} mmHg on standing. This meets the definition of orthostatic hypotension.`),
      action: L("Hekimine danış; ilaçların (tansiyon ilaçları, beta bloker, idrar söktürücü) ve sıvı alımın gözden geçirilmeli. Ayağa yavaş kalk, önce birkaç saniye otur.",
        "Talk to your doctor; your medications (blood pressure drugs, beta blockers, diuretics) and fluid intake should be reviewed. Stand up slowly, sitting for a few seconds first."),
      source: "oh2011",
    });
  } else if (recentOrtho && recentOrtho.result.hrRise != null && recentOrtho.result.hrRise >= 30) {
    add({
      id: "orthostatic-hr", level: "watch",
      title: L("Ayağa kalkınca nabız çok artıyor", "Your pulse rises a lot when you stand up"),
      detail: L(`Tansiyon düşmedi ama nabız ${recentOrtho.result.hrRise}/dk arttı.`, `Blood pressure didn't drop, but your pulse rose by ${recentOrtho.result.hrRise}/min.`),
      action: L("Belirti eşlik ediyorsa hekimine sor; bu bulgunun değerlendirilmesi için daha uzun ayakta kalma testi gerekir.", "If symptoms come with it, ask your doctor; assessing this needs a longer standing test."),
      source: "oh2011",
    });
  }
  const lowRecent = recent.filter((r) => r.sys < 90);
  const dizzy = symptoms.filter((s) => ["dizziness", "presyncope", "syncope"].includes(s.type) && now - new Date(s.at) <= 30 * 86400000);
  if (lowRecent.length && dizzy.length) {
    add({
      id: "low-symptoms", level: "consult",
      title: L("Düşük tansiyon ve baş dönmesi", "Low blood pressure and dizziness"),
      detail: L(`Son 30 günde ${lowRecent.length} ölçüm 90 mmHg'nin altında ve ${dizzy.length} baş dönmesi ya da bayılma hissi kaydı var.`, `In the last 30 days, ${lowRecent.length} reading${lowRecent.length === 1 ? " was" : "s were"} below 90 mmHg and you logged dizziness or feeling faint ${dizzy.length} time${dizzy.length === 1 ? "" : "s"}.`),
      action: L("Ortostatik testi yap ve sonucu hekiminle paylaş. Baş dönmesi nabızdan da tansiyondan da kaynaklanabilir; bu test ikisini ayırmaya yardım eder.", "Do the orthostatic test and share the result with your doctor. Dizziness can come from your heart rate or your blood pressure; this test helps tell them apart."),
      source: "oh2011",
    });
  } else if (dizzy.length && !recentOrtho) {
    add({
      id: "dizzy-test", level: "watch",
      title: L("Baş dönmesi için ortostatik test", "An orthostatic test for dizziness"),
      detail: L(`Son 30 günde ${dizzy.length} baş dönmesi ya da bayılma hissi kaydettin.`, `You logged dizziness or feeling faint ${dizzy.length} time${dizzy.length === 1 ? "" : "s"} in the last 30 days.`),
      action: L("Ayağa kalkınca tansiyonun düşüp düşmediğini görmek için ortostatik testi yap.", "Do the orthostatic test to see whether your blood pressure drops when you stand up."),
      source: "oh2011",
    });
  }

  // 6) Ölçüm zamanı: yaş ve saatin gördüğü risk durumları
  const lastDate = last?.date || null;
  const interval = age != null && age < 40 ? 3 * 365 : 365;
  const due = !lastDate || daysBetween(lastDate, today) > interval;
  const reasons = [];
  if (age != null && age >= 40) reasons.push(L(`Yaşın ${Math.round(age)}: kılavuzlar 40 yaşından sonra her yıl ölçüm önerir`, `You're ${Math.round(age)}: guidelines recommend a yearly check after 40`));
  const d30 = days.filter((d) => d.date > addDays(today, -30));
  const steps = mean(d30.map((d) => d.steps).filter((v) => v != null));
  if (steps != null && steps < 5000) reasons.push(L(`Günlük ortalama ${Math.round(steps)} adım: hareketsizlik tansiyon riskini artırır`, `${Math.round(steps)} steps a day on average: inactivity raises blood pressure risk`));
  const lowO2 = d30.filter((d) => d.spo2Min != null && d.spo2Min < 90).length;
  if (lowO2 >= 3) reasons.push(L(`${lowO2} gece oksijen düşüşü: uyku apnesi yüksek tansiyonun sık nedenlerindendir`, `Oxygen dropped on ${lowO2} nights: sleep apnea is a common cause of high blood pressure`));
  if (htnEvents.length) reasons.push(L("Saatin yüksek tansiyon örüntüsü bildirdi", "Your watch reported a pattern of high blood pressure"));
  if (due && !program) {
    add({
      id: "screening", level: reasons.length >= 2 || htnEvents.length ? "watch" : "info",
      title: lastDate ? L("Tansiyon ölçme zamanı", "Time to check your blood pressure") : L("Henüz tansiyon ölçümün yok", "No blood pressure readings yet"),
      detail: lastDate ? L(`Son ölçümün ${lastDate} tarihinde.`, `Your last reading was on ${lastDate}.`) : L("Saat tansiyon ölçmez; manşetli bir aletle ölçmen gerekir.", "Your watch doesn't measure blood pressure; you need a cuff device."),
      action: L("Doğrulanmış bir aletle ölç ve sonucu buraya ekle. Bluetooth'lu aletler ölçümü Sağlık uygulamasına kendiliğinden yazar.", "Measure with a validated device and add the result here. Bluetooth devices write readings to your Health app automatically."),
      source: "esc2024",
    });
  }

  alerts.sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level));
  const level = alerts[0] && alerts[0].level !== "info" ? alerts[0].level : "ok";
  return {
    level,
    status: { ok: L("Takipte", "Monitoring"), watch: L("İzle", "Monitor"), consult: L("Hekimine danış", "Talk to your doctor"), urgent: L("Acil", "Urgent") }[level],
    alerts: alerts.map((a) => ({ ...a, source: { short: L(SOURCES[a.source].tr, SOURCES[a.source].en), doi: SOURCES[a.source].doi } })),
    program,
    programs: (store.programs || []).slice(-10).reverse(),
    last,
    readings: within(90).slice(0, 200),
    series,
    ortho,
    screening: { due, lastDate, reasons },
    htnEvents: htnEvents.length,
    limits: L("Akıllı saat tansiyon ölçmez. Apple Watch'un tansiyon bildirimi yalnızca bir örüntü uyarısıdır; bildirim gelmemesi tansiyonun normal olduğu anlamına gelmez. Değerler manşetli aletle yapılan ölçümlerdir; Biyokart tanı koymaz.",
      "Smartwatches don't measure blood pressure. Apple Watch's hypertension notification is only a pattern alert; not getting one doesn't mean your blood pressure is normal. Values are cuff measurements; Biyokart doesn't diagnose."),
    sources: Object.values(SOURCES).map((s) => ({ short: L(s.tr, s.en), doi: s.doi })),
  };
}

/** Programın gün gün durumu ve ilk gün hariç ortalaması */
function evaluateProgram(p, all, today) {
  const end = addDays(p.startDate, PROGRAM_DAYS - 1);
  const grid = [];
  for (let i = 0; i < PROGRAM_DAYS; i++) {
    const date = addDays(p.startDate, i);
    const rs = all.filter((r) => r.date === date);
    grid.push({ day: i + 1, date, morning: rs.filter((r) => r.session === "morning").length, evening: rs.filter((r) => r.session === "evening").length, other: rs.filter((r) => r.session === "other").length });
  }
  const used = all.filter((r) => r.date > p.startDate && r.date <= end);
  const validDays = new Set(used.map((r) => r.date)).size;
  const complete = today > end;
  const day = Math.min(PROGRAM_DAYS, daysBetween(p.startDate, today) + 1);
  // ESH: en az 3 gün (ilk gün hariç) ve 12 ölçüm; daha azıyla sonuç "ön sonuç" olarak gösterilmez
  const enough = validDays >= 3 && used.length >= 12;
  const result = enough
    ? (() => {
      const sys = round(mean(used.map((r) => r.sys)));
      const dia = round(mean(used.map((r) => r.dia)));
      return { sys, dia, n: used.length, days: validDays, class: classifyHome(sys, dia), final: complete };
    })()
    : null;
  return { id: p.id, startDate: p.startDate, endDate: end, day, days: PROGRAM_DAYS, complete, grid, result, readingsUsed: used.length, validDays };
}

module.exports = { bpReport, newReading, newOrthostatic, cleanReading, classifyHome, orthostaticResult, evaluateProgram, sessionOf, PROGRAM_DAYS };
